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
  assert.equal(await as(invited, { action: 'update', path: 'users', id: 'invited', data: { ownerUid: 'owner', isTeamMember: true } }), 200);
  assert.equal(await as(invited, { action: 'update', path: 'users/owner/team', id: 'invite1', data: { memberId: 'invited', status: 'active' } }), 200);
  assert.equal(await as(invited, { action: 'get', path: 'users/owner/pos', id: 'main' }), 200);
  const fresh = { id: 'fresh', email: 'fresh@example.com' };
  assert.equal(await as(fresh, { action: 'set', path: 'users', id: 'fresh', data: { email: fresh.email } }), 200);
  assert.equal(await as(fresh, { action: 'set', path: 'users/fresh/pos', id: 'main', data: { payload: {} } }), 200);
});
