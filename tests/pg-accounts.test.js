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

test('the Google button: where the browser goes, where it comes back to, and what the page is told', async () => {
  const open = async (pathname, search, replies) => {
    const sent = [], gone = [], window = {}, ctx = vm.createContext({ window, URLSearchParams, console, Promise, setTimeout, clearTimeout, location: { origin: ORIGIN, pathname, search, assign: (to) => gone.push(to) },
      fetch: async (_to, init) => { const body = JSON.parse(init.body), reply = replies[body.action]; sent.push(body); return { ok: !!reply, status: reply ? 200 : 503, json: async () => reply || { ok: false, error: 'not set up' } }; } });
    vm.runInContext(CLIENT, ctx); vm.runInContext(COMPAT, ctx);
    return { sent, gone, google: ctx.Appwrite.google, auth: window.clsBackend.auth() };
  };
  for (const [page, search, back] of [['/cashflow/signin.html', '?invite=a', '/cashflow/signin.html?invite=a'], ['/cashflow/accept-invite.html', '?i=1&owner=2', '/cashflow/accept-invite.html?i=1&owner=2'], ['/cashflow/other.html', '', '/cashflow/signin.html']]) {
    const p = await open(page, search, { google: { url: 'https://accounts.google.com/x' }, options: { google: true } });
    p.auth.signInWithPopup({ provider: 'google' }); await sleep(20);
    assert.deepEqual(p.gone, ['https://accounts.google.com/x']); assert.equal(p.sent.find((b) => b.action === 'google').back, ORIGIN + back); assert.equal(await p.google.ready(), true);
  }
  const off = await open('/cashflow/signin.html', '?google=password', {});
  assert.equal(await off.google.ready(), false); await assert.rejects(off.auth.signInWithPopup(), /not set up/);
  assert.match(off.google.problem(), /sign in with your password/); assert.equal((await open('/', '?google=<b>', {})).google.problem(), '');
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
    // the admin portal's password reset (pos-admin-data, resetPassword): the old password stops, signed-in devices stay until they are signed out
    await lib.users().updatePassword('fixed', 'reset-password');
    await b.account.get();
    await lib.users().deleteSessions('fixed');
    await refused(b.account.get(), 401); await refused(b.auth.signInWithEmailAndPassword('made@example.test', 'made-password'), 401);
    await b.auth.signInWithEmailAndPassword('made@example.test', 'reset-password');
    await pool.query("update accounts.users set active = false where id = 'fixed'");
    await refused(b.account.get(), 401); await refused(b.auth.signInWithEmailAndPassword('made@example.test', 'reset-password'), 401);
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

  await t.test('Google: a new person, the same person again, and the safety rules', async () => {
    const HOME = ORIGIN + '/cashflow/signin.html', asked = [];
    let claims = {}, answer = null;
    const google = { id: 'client-1', secret: 'made-up', fetch: async (to, init) => { asked.push([to, new URLSearchParams(init.body)]); return answer || { ok: true, status: 200, json: async () => ({ id_token: 'x.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.x' }) }; } };
    const withGoogle = createAccounts(pool, { adminEmail: lib.ADMIN_EMAIL, google });
    let n = 0; const ip = () => '10.2.0.' + ++n;
    const begin = async (back = HOME, origin = ORIGIN) => {
      const res = await withGoogle.handler({ httpMethod: 'POST', headers: { origin, 'x-nf-client-connection-ip': ip() }, body: JSON.stringify({ action: 'google', back }) });
      return { status: res.statusCode, url: res.statusCode === 200 && new URL(JSON.parse(res.body).url), cookie: (res.headers['Set-Cookie'] || '').split(';')[0], flags: res.headers['Set-Cookie'] };
    };
    const finish = async (query, cookie) => {
      const res = await withGoogle.handler({ httpMethod: 'GET', headers: { referer: 'https://accounts.google.com/', cookie, 'x-nf-client-connection-ip': ip() }, queryStringParameters: query });
      const session = res.multiValueHeaders['Set-Cookie'].map((c) => c.split(';')[0]).find((c) => c.startsWith(COOKIE + '='));
      assert.equal(res.statusCode, 302); assert.match(res.multiValueHeaders['Set-Cookie'][0], /^__Host-cls-google=;.*Max-Age=0$/);
      return { to: res.headers.Location, session };
    };
    const good = (start, who) => ({ iss: 'https://accounts.google.com', aud: 'client-1', exp: Date.now() / 1000 + 600, nonce: start.url.searchParams.get('nonce'), email_verified: true, ...who });
    const signIn = async (who, back) => { const start = await begin(back); claims = good(start, who); return finish({ code: 'c', state: start.url.searchParams.get('state') }, start.cookie); };

    const start = await begin(HOME + '?invite=i1&owner=o1&google=failed#x');
    assert.equal(start.url.origin + start.url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    for (const flag of ['HttpOnly', 'Secure', 'SameSite=Lax', 'Max-Age=600']) assert.ok(start.flags.includes(flag));
    claims = good(start, { sub: 'g-1', email: 'Gina@Example.test', name: 'Gina' });
    const first = await finish({ code: 'the-code', state: start.url.searchParams.get('state') }, start.cookie);
    assert.equal(first.to, HOME + '?invite=i1&owner=o1'); // back where they came from, without the old message
    const [to, sent] = asked[0];
    assert.equal(to, 'https://oauth2.googleapis.com/token');
    assert.deepEqual([sent.get('code'), sent.get('redirect_uri')], ['the-code', ORIGIN + '/.netlify/functions/account']);
    assert.equal(require('node:crypto').createHash('sha256').update(sent.get('code_verifier')).digest('base64url'), start.url.searchParams.get('code_challenge'));
    const gina = (await browser({ cookie: first.session })).auth.currentUser;
    assert.deepEqual([gina.email, gina.displayName], ['gina@example.test', 'Gina']);
    // the same Google account with another address is still the same person
    assert.equal((await browser({ cookie: (await signIn({ sub: 'g-1', email: 'new-address@example.test' })).session })).auth.currentUser.uid, gina.uid);
    await refused((await browser()).auth.signInWithEmailAndPassword('gina@example.test', 'anything-long'), 401); // no password exists

    const no = async (result, word) => { assert.equal(result.session, undefined); assert.equal(new URL(result.to).searchParams.get('google'), word); };
    // somebody registered this address with a password of their own: Google must not let the real owner into that account
    await no(await signIn({ sub: 'g-2', email: 'shop@example.test' }), 'password');
    await no(await signIn({ sub: 'g-3', email: lib.ADMIN_EMAIL }), 'refused');
    await no(await signIn({ sub: 'g-4', email: 'unchecked@example.test', email_verified: false }), 'refused');
    await no(await signIn({ sub: 'g-5', email: 'gina@example.test' }), 'refused'); // the address has gone to another Google account
    for (const wrong of [{ aud: 'another-client' }, { iss: 'https://evil.example' }, { exp: 1 }, { nonce: 'of another sign-in' }, { sub: '' }]) await no(await signIn({ sub: 'g-6', email: 'six@example.test', ...wrong }), 'failed');
    assert.equal(await count("accounts.users where email in ('unchecked@example.test', 'six@example.test')"), 0);
    // a moved customer who only ever used Google gets their own account; a switched-off one stays out
    await pool.query("insert into accounts.users (id, email) values ('google-only', 'moved-google@example.test')");
    const moved = await signIn({ sub: 'g-7', email: 'moved-google@example.test' });
    assert.equal((await browser({ cookie: moved.session })).auth.currentUser.uid, 'google-only');
    await pool.query("update accounts.users set active = false where id = 'google-only'");
    await no(await signIn({ sub: 'g-7', email: 'moved-google@example.test' }), 'refused');

    // a code only works in the browser that asked for it
    const mine = await begin(), other = await begin(); claims = good(mine, { sub: 'g-8', email: 'eight@example.test' });
    const before = asked.length, state = mine.url.searchParams.get('state');
    for (const [query, cookie] of [[{ code: 'c', state }, other.cookie], [{ code: 'c', state }, ''], [{ code: 'c', state: 'x' }, mine.cookie], [{ state }, mine.cookie]]) await no(await finish(query, cookie), 'failed');
    assert.equal(asked.length, before); // Google was not even asked
    await no(await finish({ error: 'access_denied', state }, mine.cookie), 'cancelled');
    answer = { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) }; await no(await finish({ code: 'used', state }, mine.cookie), 'failed'); answer = null;
    // never to another website, neither at the start nor with a made-up cookie
    for (const [back, origin] of [['https://evil.example/x', ORIGIN], ['//evil.example', ORIGIN], ['', ORIGIN], [HOME, '']]) assert.equal((await begin(back, origin)).status, 400, back);
    assert.equal((await begin(HOME, 'https://evil.example')).status, 403);
    const forged = mine.cookie.split('.')[0] + '.' + Buffer.from('https://evil.example/').toString('base64url');
    assert.equal(new URL((await finish({ code: 'c', state }, forged)).to).origin, ORIGIN);
    // without the two settings there is no button, and the address answers politely
    const off = createAccounts(pool, { adminEmail: lib.ADMIN_EMAIL, google: {} }), ask = async (made, action) => { const r = await made.handler({ httpMethod: 'POST', headers: { origin: ORIGIN }, body: JSON.stringify({ action, back: HOME }) }); return [r.statusCode, JSON.parse(r.body).google]; };
    assert.deepEqual([await ask(off, 'options'), await ask(off, 'google'), await ask(withGoogle, 'options')], [[200, false], [503, undefined], [200, true]]);
    await lib.users().delete(gina.uid); assert.equal(await count("accounts.google where subject = 'g-1'"), 0);
  });

  await t.test('guessing is stopped', async () => {
    const b = await browser(); let code;
    for (let i = 0; i < 21; i++) await b.account.createEmailPasswordSession('guess@example.test', 'guess-' + i).catch((e) => { code = e.code; });
    assert.equal(code, 429);
    await (await browser()).account.createEmailPasswordSession('moved@example.test', 'password'); // others are not affected
  });
});
