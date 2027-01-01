'use strict';
// Who may read and write which document (canRead, canWrite, sanitizeProfileWrite in netlify/lib/appwrite.js), through the real function, with documents in memory.
const test = require('node:test');
const assert = require('node:assert/strict');
const lib = require('../netlify/lib/appwrite');
const { handler } = require('../netlify/functions/appwrite-docs');

const docs = new Map(), key = (path, id) => path + '|' + id, put = (path, id, data) => docs.set(key(path, id), JSON.stringify(data));
const under = (path) => [...docs.keys()].filter((k) => k.startsWith(path + '|')).map((k) => k.slice(path.length + 1));
const read = (path, id) => (docs.has(key(path, id)) ? { id, data: JSON.parse(docs.get(key(path, id))), stamp: 's' } : null);
let who;
const as = async (user, body) => { who = user; const r = await handler({ httpMethod: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify(body) }); return r.statusCode; };
const owner = { id: 'owner', email: 'owner@example.com' }, stranger = { id: 'stranger', email: 'stranger@example.com' }, invited = { id: 'invited', email: 'invited@example.com' };

test.before(() => lib.useStore({ get: async (p, i) => read(p, i), list: async (p) => under(p).map((i) => read(p, i)), stamps: async (p) => new Map(under(p).map((i) => [i, 's'])), save: async (p, i, d) => put(p, i, d), remove: async (p, i) => docs.delete(key(p, i)), accounts: { userOf: async () => who } }));
test.after(() => lib.useStore(null));
test.beforeEach(() => {
  docs.clear();
  for (const u of [owner, stranger, invited]) put('users', u.id, { email: u.email });
  put('users/owner/pos', 'main', { payload: { sales: [{ id: 'S1' }] } });
  put('users/owner/team', 'invite1', { email: invited.email, status: 'pending', inviteToken: 'invite1' });
});

test('only the owner and the team write in a business', async () => {
  for (const path of ['users/owner/team', 'users/owner/pos', 'users/owner/clients', 'users/owner/pos/main/sales']) {
    for (const action of ['set', 'update', 'add']) assert.equal(await as(stranger, { action, path, id: 'stranger', data: { email: stranger.email, uid: 'stranger', ownerUid: 'stranger', status: 'accepted' } }), 403, action + ' ' + path);
    assert.equal(await as(stranger, { action: 'bulkReplace', path, id: 'stranger', data: {}, collections: { x: [] } }), 403, 'bulkReplace ' + path);
  }
  await as(stranger, { action: 'update', path: 'users', id: 'stranger', data: { ownerUid: 'owner', isTeamMember: true } });
  assert.equal(read('users', 'stranger').data.ownerUid, undefined);
  assert.equal(await as(stranger, { action: 'get', path: 'users/owner/pos', id: 'main' }), 403);
  assert.equal(await as(stranger, { action: 'stamps', path: 'users/owner/pos' }), 403);
  assert.deepEqual(under('users/owner/team'), ['invite1']);
});
test('a signed-in user without an e-mail address owns nothing of others', async () => {
  const nobody = { id: 'nobody', email: '' };
  for (const body of [{ action: 'get', path: 'users/owner/pos', id: 'main' }, { action: 'stamps', path: 'users/owner/pos' }, { action: 'set', path: 'users/owner/pos', id: 'main', data: {} }, { action: 'delete', path: 'users/owner/pos', id: 'main' }]) assert.equal(await as(nobody, body), 403, body.action);
});
test('what has to work still works: the owner, an invited member, a new account', async () => {
  assert.equal(await as(owner, { action: 'get', path: 'users/owner/pos', id: 'main' }), 200);
  assert.equal(await as(owner, { action: 'set', path: 'users/owner/clients', id: 'c1', data: { name: 'x' } }), 200);
  // as the sign-in page does it: first the own profile, then the invitation
  assert.equal(await as(invited, { action: 'update', path: 'users', id: 'invited', data: { ownerUid: 'owner', isTeamMember: true, inviteToken: 'invite1' } }), 200);
  assert.equal(read('users', 'invited').data.inviteToken, undefined); // the secret is not kept
  assert.equal(await as(invited, { action: 'update', path: 'users/owner/team', id: 'invite1', data: { memberId: 'invited', status: 'active' } }), 200);
  assert.equal(await as(invited, { action: 'get', path: 'users/owner/pos', id: 'main' }), 200);
  const fresh = { id: 'fresh', email: 'fresh@example.com' };
  assert.equal(await as(fresh, { action: 'set', path: 'users', id: 'fresh', data: { email: fresh.email } }), 200);
  assert.equal(await as(fresh, { action: 'set', path: 'users/fresh/pos', id: 'main', data: { payload: {} } }), 200);
});

const DAY = 86400000, inDays = (n) => new Date(Date.now() + n * DAY).toISOString();
const profile = async (user, data, extra) => { assert.equal(await as(user, { action: 'set', path: 'users', id: user.id, data, ...extra }), 200); return read('users', user.id).data; };

test('an invitation needs the secret from its link, not only the e-mail address', async () => {
  const join = (inviteToken) => profile(invited, { ownerUid: 'owner', isTeamMember: true, inviteToken });
  assert.equal((await join()).ownerUid, undefined);
  assert.equal((await join('guess')).ownerUid, undefined);
  // the secret cannot be looked up by somebody who only has the address
  const find = async (filters) => { who = invited; const r = await handler({ httpMethod: 'POST', headers: { authorization: 'Bearer x' }, body: JSON.stringify({ action: 'query', path: 'users/owner/team', options: { filters } }) }); assert.equal(r.statusCode, 200, r.body); return JSON.parse(r.body).docs.length; };
  assert.equal(await find([]), 0);
  assert.equal(await find([{ field: 'email', op: '==', value: invited.email }]), 0);
  assert.equal(await find([{ field: 'inviteToken', op: '==', value: 'invite1' }]), 1);
  put('users/owner/team', 'invite1', { email: invited.email, status: 'pending', inviteToken: 'invite1', expiresAt: inDays(-1) });
  assert.equal((await join('invite1')).ownerUid, undefined, 'expired');
  put('users/owner/team', 'invite1', { email: invited.email, status: 'revoked', inviteToken: 'invite1' });
  assert.equal((await join('invite1')).ownerUid, undefined, 'revoked');
  put('users/owner/team', 'invite1', { email: invited.email, status: 'pending', inviteToken: 'invite1', expiresAt: inDays(1) });
  assert.equal((await join('invite1')).ownerUid, 'owner');
});
test('a customer cannot mark the POS as paid, extend the trial or enable a disabled account', async () => {
  const before = { email: owner.email, name: 'A', posPaid: false, posSubscriptionStatus: 'trial', posTrialEnd: inDays(-1), posBillingLockAt: inDays(1), posInvoiceBilling: true };
  const wish = { name: 'B', posPaid: true, posSubscriptionStatus: 'active', posAccountStatus: 'live', posNextPaymentDue: inDays(999), posTrialEnd: inDays(999), posIsTestAccount: true, isTestAccount: true, customerType: 'test', posBillingLockAt: { __delete: true }, posInvoiceBilling: false, posAutopayCustomerId: 'x', posAutopayMethod: 'y', posOnepaySubscriptionId: 'z', adminAccess: true };
  put('users', 'owner', before);
  assert.deepEqual(await profile(owner, wish), { ...before, name: 'B' });
  assert.deepEqual(await profile(owner, { name: 'C' }, { merge: false }), { ...before, name: 'C' }, 'replacing the whole profile keeps them too');
  assert.equal(await as(owner, { action: 'bulkReplace', path: 'users', id: 'owner', data: wish }), 200);
  assert.deepEqual(read('users', 'owner').data, { ...before, name: 'B' });
  assert.equal(await as(owner, { action: 'delete', path: 'users', id: 'owner' }), 403);
  assert.equal(await as(owner, { action: 'set', path: 'users', id: 'somebody', data: { uid: 'owner', posPaid: true } }), 403);
  // through a second account that names the first as its owner
  put('users', 'invited', { email: invited.email, ownerUid: 'owner', posPaid: false });
  await as(owner, { action: 'update', path: 'users', id: 'invited', data: { posPaid: true, adminAccess: true, role: 'staff' } });
  assert.deepEqual(read('users', 'invited').data, { email: invited.email, ownerUid: 'owner', posPaid: false, role: 'staff' });
  // payment records
  put('users/owner/posInvoices', 'I1', { status: 'unpaid' });
  for (const action of ['set', 'update', 'delete']) assert.equal(await as(owner, { action, path: 'users/owner/posInvoices', id: 'I1', data: { status: 'paid' } }), 403);
  assert.equal(await as(owner, { action: 'set', path: 'subscriptionPayments', id: 'owner-1', data: { uid: 'owner', status: 'verified' } }), 403);
  assert.equal(await as(owner, { action: 'get', path: 'users/owner/posInvoices', id: 'I1' }), 200);
  // disabled by an administrator
  put('users', 'owner', { posSubscriptionStatus: 'paused', posAccountPaused: true });
  assert.deepEqual(await profile(owner, { posAccountPaused: false, posSubscriptionStatus: 'payment-required' }), { posSubscriptionStatus: 'paused', posAccountPaused: true });
});
test('sign-up, the payment reminder and the POS account repair still write what they need', async () => {
  const fresh = { id: 'fresh', email: 'fresh@example.com' };
  const signUp = { email: fresh.email, role: 'owner', customerType: 'customer', posEnabled: true, posPlan: 'pos', posTrialStart: inDays(0), posTrialEnd: inDays(7), posPaid: false, posSubscriptionStatus: 'trial', posPaymentReminderStatus: 'scheduled', posBusinessName: 'Cafe', plan: 'pos', paid: false };
  assert.deepEqual(await profile(fresh, signUp), signUp);
  assert.deepEqual(await profile(fresh, signUp), signUp, 'signing up again changes nothing');
  const due = { posSubscriptionStatus: 'payment-required', posAccountPaused: true, posPaymentReminderStatus: 'due', posPaymentReminderAt: inDays(0) };
  assert.deepEqual(await profile(fresh, due), { ...signUp, ...due });
  docs.delete(key('users', 'fresh'));
  for (const posTrialEnd of [inDays(60), '', 'never', { __delete: true }]) {
    docs.delete(key('users', 'fresh'));
    const end = (await profile(fresh, { ...signUp, posTrialEnd })).posTrialEnd;
    assert.ok(Math.abs(Date.parse(end) - Date.parse(inDays(7))) < 5000, 'the normal 7 days');
  }
  assert.deepEqual(await profile(owner, { posEnabled: true, posPlan: 'pos' }), { email: owner.email, posEnabled: true, posPlan: 'pos' });
});

test('plan, price, limits and feature switches stay as the administrator set them', async () => {
  const at = '2026-12-01T00:00:00.000Z', later = '2099-01-01T00:00:00.000Z', plan = { tier: 'pro', exceptionAmount: 9000 }, tax = { enabled: true, rate: 18 };
  const main = () => read('users/owner/pos', 'main').data.payload;
  const push = (settings, times, extra) => as(owner, { action: 'set', path: 'users/owner/pos', id: 'main', data: { payload: { settings, syncMeta: { settings: times }, ...extra } } });
  put('users/owner/pos', 'main', { payload: { settings: { plan, invoiceTax: tax, business: 'Old' }, syncMeta: { settings: { plan: at, business: at } }, sales: [{ id: 'S1' }] } });
  // an ordinary device: its own settings and sales arrive, nothing about the plan changes
  assert.equal(await push({ plan, invoiceTax: tax, business: 'New' }, { plan: at, business: later }, { sales: [{ id: 'S2' }] }), 200);
  assert.deepEqual([main().settings, main().syncMeta.settings.plan, main().sales.map((x) => x.id).sort()], [{ plan, invoiceTax: tax, business: 'New' }, at, ['S1', 'S2']]);
  // other values, also with a later time, for keys that exist and keys that do not
  for (const time of [at, later, '', 'x', '+275760-09-13T00:00:00.000Z']) {
    assert.equal(await push({ plan: { tier: 'starter' }, invoiceTax: null, subscription: { enforced: false }, features: { a: true }, locationFeatures: {}, invoiceExtras: {} }, { plan: time, features: time }), 200);
    assert.deepEqual(main().settings, { plan, invoiceTax: tax, business: 'New' });
    assert.ok(Date.parse(main().syncMeta.settings.plan) >= (Date.parse(time) || 0), 'the device takes over the stored value');
  }
  // not by emptying, replacing or deleting the document either
  for (const body of [{ action: 'set', merge: false, data: {} }, { action: 'set', data: { payload: null } }, { action: 'set', data: { payload: { __delete: true } } }, { action: 'delete' }, { action: 'bulkReplace', data: { payload: { settings: {} } } }])
    await as(owner, { path: 'users/owner/pos', id: 'main', ...body });
  for (const name of ['pos', 'p.os']) assert.equal(await as(owner, { action: 'bulkReplace', path: 'users', id: 'owner', data: {}, collections: { [name]: [] } }), 403);
  assert.deepEqual(main().settings.plan, plan);
  // a new account cannot choose its own price
  assert.equal(await as(stranger, { action: 'set', path: 'users/stranger/pos', id: 'main', data: { payload: { settings: { business: 'B', plan: { tier: 'starter', exceptionAmount: 1 } } } } }), 200);
  assert.deepEqual(read('users/stranger/pos', 'main').data.payload.settings, { business: 'B' });
});
