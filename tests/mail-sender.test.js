'use strict';
// Only signed-in people and administrators of the POS portal can send e-mail through our mailbox.
const test = require('node:test');
const assert = require('node:assert/strict');
process.env.POS_ADMIN_TOKEN_SECRET = process.env.POS_ADMIN_TOKEN_SECRET || 'x'.repeat(40);
const store = require('../netlify/lib/admin-store');
const admins = { boss: { id: 'boss', email: 'boss@ceylonrylabs.io', active: true }, gone: { id: 'gone', email: 'gone@ceylonrylabs.io', active: false }, helper: { id: 'helper', email: 'helper@ceylonrylabs.io', active: true, role: 'support' } };
store.getAdmin = async (id) => admins[id] || null;
const lib = require('../netlify/lib/appwrite');
const { signToken } = require('../netlify/lib/admin-auth');
const { mailSender } = require('../netlify/lib/mail-sender');

test.before(() => lib.useStore({ accounts: { userOf: async (t) => (t === 'customer' ? { id: 'u1', email: 'shop@example.com', name: '' } : null) } }));
test.after(() => lib.useStore(null));
const event = (token, body) => ({ httpMethod: 'POST', headers: token ? { authorization: 'Bearer ' + token } : {}, body: JSON.stringify(body || {}) });

test('strangers are refused by every function that sends to a chosen address', async () => {
  for (const name of ['send-invite', 'send-invoice', 'send-payslip', 'send-welcome', 'emailjs-reminder']) {
    const { handler } = require('../netlify/functions/' + name);
    for (const token of ['', 'made-up', 'a.b.c']) assert.equal((await handler(event(token, { to: 'x@example.com' }))).statusCode, 401, name);
    assert.notEqual((await handler(event('customer', {}))).statusCode, 401, name);
  }
});
test('a customer and an active portal administrator may send', async () => {
  const token = (a) => signToken({ id: a.id, email: a.email }).token;
  assert.equal((await mailSender(event('customer'))).sender.email, 'shop@example.com');
  assert.equal((await mailSender(event(token(admins.boss)))).sender.email, admins.boss.email);
  for (const a of [admins.gone, admins.helper, { id: 'nobody', email: 'nobody@ceylonrylabs.io' }]) assert.equal((await mailSender(event(token(a)))).denied.statusCode, 401, a.id);
});
