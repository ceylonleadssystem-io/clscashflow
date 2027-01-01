'use strict';
// scripts/server/pg-accounts.cjs (sign-in on our own server), used through the real browser code: assets/account-client.js + appwrite-compat.js.
// Needs TEST_DATABASE_URL, an EMPTY database whose name ends in _test (it is wiped). The first two tests run without it.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createAccounts, hashPassword, passwordMatches, COOKIE } = require('../scripts/server/pg-accounts.cjs');

const ORIGIN = 'https://ceylonrylabs.io', CLIENT = fs.readFileSync(path.join(__dirname, '../assets/account-client.js'), 'utf8'), COMPAT = fs.readFileSync(path.join(__dirname, '../assets/appwrite-compat.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('passwords: our own hashes and those made elsewhere (the format Appwrite exports) are checked', async () => {
  const reference = '$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc'; // from the argon2 reference test suite
  assert.equal(await passwordMatches('password', reference), true);
  assert.equal(await passwordMatches('Password', reference), false);
  const own = await hashPassword('අඹ-secret'), again = await hashPassword('අඹ-secret');
  assert.notEqual(own, again);
  assert.equal(await passwordMatches('අඹ-secret', own), true);
  for (const broken of ['', null, 'plain', '$2y$10$abc']) assert.equal(await passwordMatches('plain', broken), false);
});

test('the browser client has every account function the pages and the POS use', () => {
  const ctx = vm.createContext({}); vm.runInContext(CLIENT, ctx);
  const used = new Set();
  for (const file of ['assets/appwrite-compat.js', 'cashflow/reset-password.html', 'pos-react/src/services/appwrite/appwriteCompat.js']) for (const m of fs.readFileSync(path.join(__dirname, '..', file), 'utf8').matchAll(/\baccount\.(\w+)\(/g)) used.add(m[1]);
  assert.ok(used.size > 7);
  for (const name of used) assert.equal(typeof new ctx.Appwrite.Account()[name], 'function', name);
});

const url = process.env.TEST_DATABASE_URL;
test('with a real PostgreSQL', { skip: !url && 'TEST_DATABASE_URL is not set' }, async (t) => {
  const { Pool } = require('pg');
  const wipe = new Pool({ connectionString: url, max: 1, idleTimeoutMillis: 0 }); // stays open: the lock keeps the other database test waiting
  assert.match((await wipe.query('select current_database() as name')).rows[0].name, /_test$/);
  await wipe.query('select pg_advisory_lock(1)');
  await wipe.query('drop schema if exists pos, accounts cascade; drop table if exists documents');
  const lib = require('../netlify/lib/appwrite'), { start, createStore } = require('../scripts/server/pg-store.cjs');
  const { pool } = await start(lib, url), mails = [];
  const accounts = createAccounts(pool, { adminEmail: lib.ADMIN_EMAIL, sendMail: async (to, link) => { mails.push({ to, link: new URL(link) }); } });
  lib.useStore(createStore(pool, accounts));
  const docs = require('../netlify/functions/appwrite-docs').handler;
  t.after(async () => { lib.useStore(null); await pool.end(); await wipe.end(); });

  // a browser: its own cookies, the site's real scripts, and the server functions behind fetch
  let address = 0;
  async function browser(options = {}) {
    const jar = { cookie: options.cookie || '' }, ip = '10.0.0.' + ++address;
    const fetch = async (to, init) => {
      const event = { httpMethod: 'POST', headers: { origin: options.origin || ORIGIN, 'x-nf-client-connection-ip': ip, cookie: 'x=1; ' + jar.cookie, authorization: (init.headers || {}).Authorization }, body: init.body };
      const res = await (to.endsWith('/account') ? accounts.handler : docs)(event), set = (res.headers || {})['Set-Cookie'];
      if (set) { jar.last = set; jar.cookie = /Max-Age=0$/.test(set) ? '' : set.split(';')[0]; }
      return { ok: res.statusCode < 400, status: res.statusCode, json: async () => JSON.parse(res.body) };
    };
    const window = {}, ctx = vm.createContext({ window, fetch, location: { origin: ORIGIN }, console, Promise, setTimeout, clearTimeout });
    vm.runInContext(CLIENT, ctx); vm.runInContext(COMPAT, ctx);
    const auth = window.clsBackend.auth();
    await new Promise((r) => auth.onAuthStateChanged(r));
    return { auth, jar, fetch, db: window.clsBackend.firestore(), account: new ctx.Appwrite.Account() };
  }
  const refused = (promise, code) => assert.rejects(promise, (e) => e.code === code);
  const count = async (sql, values) => Number((await pool.query('select count(*) from ' + sql, values)).rows[0].count);

  await t.test('sign up, save, sign out, sign in again on another device', async () => {
    const a = await browser();
    assert.equal(a.auth.currentUser, null);
    const { user } = await a.auth.createUserWithEmailAndPassword(' Shop@Example.test ', 'first-password');
    assert.equal(user.email, 'shop@example.test');
    for (const part of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Path=/']) assert.ok(a.jar.last.includes(part));
    await user.updateProfile({ displayName: 'Ann' });
    await a.db.collection('users').doc(user.uid).set({ name: 'Ann', email: user.email });
    const old = a.jar.cookie; await a.auth.signOut();
    assert.equal((await browser({ cookie: old })).auth.currentUser, null); // the old cookie is worth nothing now
    const b = await browser(), again = (await b.auth.signInWithEmailAndPassword('SHOP@example.test', 'first-password')).user;
    assert.deepEqual([again.uid, again.displayName], [user.uid, 'Ann']);
    assert.equal((await b.db.collection('users').doc(user.uid).get()).data().name, 'Ann');
    assert.equal((await browser({ cookie: b.jar.cookie })).auth.currentUser.uid, user.uid); // a reload keeps the session
  });

  await t.test('wrong password and unknown address get the same answer; nobody else reads the data', async () => {
    const b = await browser(), messages = [];
    for (const who of ['shop@example.test', 'nobody@example.test']) await assert.rejects(b.auth.signInWithEmailAndPassword(who, 'wrong-password'), (e) => !!messages.push([e.code, e.message]));
    assert.deepEqual(messages[0], messages[1]);
    await refused(b.auth.createUserWithEmailAndPassword('shop@example.test', 'other-password'), 409);
    await refused(b.auth.createUserWithEmailAndPassword('new@example.test', 'short'), 400);
    await refused(b.auth.createUserWithEmailAndPassword('not an address', 'long-enough'), 400);
    const owner = (await lib.users().list([], 'shop@example.test')).users[0];
    await b.auth.createUserWithEmailAndPassword('thief@example.test', 'thief-password');
    await assert.rejects(b.db.collection('users').doc(owner.$id).get(), /Not allowed/);
  });

  await t.test('nobody can sign up as the administrator or choose an id', async () => {
    const b = await browser();
    await refused(b.auth.createUserWithEmailAndPassword(lib.ADMIN_EMAIL.toUpperCase(), 'long-enough'), 409);
    const owner = (await lib.users().list([], 'shop@example.test')).users[0];
    const res = await b.fetch('/account', { body: JSON.stringify({ action: 'create', id: owner.$id, userId: 'x', email: 'id@example.test', password: 'long-enough' }) });
    assert.match((await res.json()).user.$id, /^[0-9a-f]{20}$/);
  });

  await t.test('another website gets nowhere, and odd requests are refused', async () => {
    const b = await browser(), ask = async (body, origin) => (await accounts.handler({ httpMethod: 'POST', headers: { origin: origin || ORIGIN }, body })).statusCode;
    assert.equal(await ask('{"action":"get"}', 'https://evil.example'), 403);
    for (const body of ['', 'null', '[]', '{', '{"action":"constructor"}', '{"action":"migrate"}']) assert.equal(await ask(body), 400, body);
    assert.equal(await ask('{"action":"signIn","email":{"a":1},"password":["x"]}'), 401);
    await refused(b.account.createJWT(), 401);
  });

  await t.test('an access token ends with its session, and is not a cookie', async () => {
    const b = await browser(); const { user } = await b.auth.signInWithEmailAndPassword('shop@example.test', 'first-password');
    const token = await user.getIdToken(), event = { headers: { authorization: 'Bearer ' + token } };
    assert.equal((await lib.getUserFromEvent(event)).id, user.uid);
    assert.equal((await lib.appwriteAdmin().auth().verifyIdToken(token)).email, 'shop@example.test');
    assert.equal((await browser({ cookie: COOKIE + '=' + token })).auth.currentUser, null);
    assert.equal(await lib.getUserFromEvent({ headers: { authorization: 'Bearer ' + b.jar.cookie.split('=')[1] } }), null);
    assert.equal(await count('accounts.tokens where hash = $1', [token]), 0); // only its hash is stored
    await b.auth.signOut();
    assert.equal(await lib.getUserFromEvent(event), null);
    await assert.rejects(lib.appwriteAdmin().auth().verifyIdToken(token));
  });

  await t.test('moving to another POS address: the link works once, for its own user, in time', async () => {
    const owner = (await lib.users().list([], 'shop@example.test')).users[0], b = await browser();
    const { secret } = await lib.users().createToken(owner.$id, 64, 60);
    await refused(b.auth.signInWithToken('someone-else', secret), 401);
    assert.equal((await b.auth.signInWithToken(owner.$id, secret)).user.uid, owner.$id);
    await refused((await browser()).auth.signInWithToken(owner.$id, secret), 401);
    const late = await lib.users().createToken(owner.$id, 64, 60);
    await pool.query("update accounts.tokens set expires_at = now() - interval '1 second' where kind = 'handoff'");
    await refused(b.auth.signInWithToken(owner.$id, late.secret), 401);
  });

  await t.test('reset password: same answer for everybody, newest link only, once, and everybody is signed out', async () => {
    const signedIn = await browser(); await signedIn.auth.signInWithEmailAndPassword('shop@example.test', 'first-password');
    const b = await browser({ origin: 'https://pos.ceylonrylabs.io' });
    await b.auth.sendPasswordResetEmail('nobody@example.test'); await b.auth.sendPasswordResetEmail('shop@example.test'); await b.auth.sendPasswordResetEmail('shop@example.test');
    await sleep(50);
    assert.deepEqual(mails.map((m) => [m.to, m.link.origin + m.link.pathname]), Array(2).fill(['shop@example.test', 'https://pos.ceylonrylabs.io/cashflow/reset-password.html']));
    const [first, second] = mails.map((m) => [m.link.searchParams.get('userId'), m.link.searchParams.get('secret')]);
    await refused(b.account.updateRecovery(...first, 'second-password'), 401);
    await refused(b.account.updateRecovery(...second, 'short'), 400); // a password that is too short does not use the link up
    await b.account.updateRecovery(...second, 'second-password');
    await refused(b.account.updateRecovery(...second, 'third-password'), 401);
    assert.equal((await browser({ cookie: signedIn.jar.cookie })).auth.currentUser, null);
    await refused(b.auth.signInWithEmailAndPassword('shop@example.test', 'first-password'), 401);
    await b.auth.signInWithEmailAndPassword('shop@example.test', 'second-password');
    await lib.appwriteAdmin().auth().generatePasswordResetLink('shop@example.test'); await sleep(50);
    assert.equal(mails[2].link.origin, ORIGIN); // sent by the administrator
  });

  await t.test('the administrator: creating, listing, blocking and deleting people', async () => {
    const made = await lib.users().create({ userId: 'fixed', email: 'Made@Example.test', password: 'made-password', name: 'Made' });
    await assert.rejects(lib.users().create({ userId: 'other', email: 'made@example.test', password: 'made-password' }), (e) => e.code === 409);
    const listed = (await lib.appwriteAdmin().auth().listUsers(1000)).users.find((u) => u.uid === 'fixed');
    assert.deepEqual([listed.email, listed.displayName, listed.disabled, listed.metadata.lastSignInTime], ['made@example.test', 'Made', false, '']);
    const b = await browser(); await b.auth.signInWithEmailAndPassword('made@example.test', 'made-password');
    await pool.query("update accounts.users set active = false where id = 'fixed'");
    await refused(b.account.get(), 401); await refused(b.auth.signInWithEmailAndPassword('made@example.test', 'made-password'), 401);
    await lib.appwriteAdmin().auth().deleteUser(made.$id);
    assert.equal(await count("accounts.tokens where user_id = 'fixed'"), 0);
    await assert.rejects(lib.users().delete('fixed'), (e) => e.code === 404);
  });

  await t.test('a password moved from Appwrite works, and is stored again with our settings', async () => {
    await pool.query("insert into accounts.users (id, email, password_hash) values ('moved', 'moved@example.test', '$argon2id$v=19$m=65536,t=2,p=1$c29tZXNhbHQ$CTFhFdXPJO1aFaMaO6Mm5c8y7cJHAph8ArZWb2GRPPc')");
    const b = await browser(); await b.auth.signInWithEmailAndPassword('moved@example.test', 'password');
    assert.match((await pool.query("select password_hash from accounts.users where id = 'moved'")).rows[0].password_hash, /m=65536,t=3,p=1/);
    await b.auth.signInWithEmailAndPassword('moved@example.test', 'password');
  });

  await t.test('guessing is stopped', async () => {
    const b = await browser(); let code;
    for (let i = 0; i < 21; i++) await b.account.createEmailPasswordSession('guess@example.test', 'guess-' + i).catch((e) => { code = e.code; });
    assert.equal(code, 429);
    await (await browser()).account.createEmailPasswordSession('moved@example.test', 'password'); // others are not affected
  });
});
