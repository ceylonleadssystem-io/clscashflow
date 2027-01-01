'use strict';
// scripts/server/import-from-appwrite.cjs against a stand-in Appwrite (the real SDK talks to it) that refuses everything except reading.
// The copying itself needs TEST_DATABASE_URL: an EMPTY database whose name ends in _test (it is wiped).
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 36);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const T1 = '2026-11-01T04:00:00.000Z', T2 = '2026-12-01T04:00:00.000Z', T3 = '2026-12-30T04:00:00.000Z';
const state = { busy: 0, writes: 0, users: [], identities: [], files: [], db: { 'ceylonry/app_documents': [], 'pos/pos_documents': [], 'pos_admin/admins': [], 'pos_admin/audit_log': [] } };
const row = (store, p, id, data, more = {}) => { const r = { $id: sha(p + '\0' + id), path: p, docId: id, data: typeof data === 'string' ? data : JSON.stringify(data), ownerUid: (/^users\/([^/]+)/.exec(p) || [])[1] || null, email: null, createdAt: T1, updatedAt: T2, ...more }; state.db[store].push(r); return r; };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x'), p = url.pathname.replace('/v1/', ''), send = (code, body) => { res.writeHead(code, { 'Content-Type': Buffer.isBuffer(body) ? 'image/png' : 'application/json' }); res.end(Buffer.isBuffer(body) ? body : JSON.stringify(body)); };
  if (req.method !== 'GET') { state.writes++; return send(401, { message: 'this key may only read', code: 401 }); }
  if (state.busy > 0) { state.busy--; return send(429, { message: 'slow down', code: 429 }); }
  const page = (rows, name) => {
    let limit = 25, from = 0;
    for (const q of [...url.searchParams].filter(([k]) => k.startsWith('queries')).map(([, v]) => JSON.parse(v))) {
      if (q.method === 'limit') limit = q.values[0];
      if (q.method === 'cursorAfter') from = rows.findIndex((r) => r.$id === q.values[0]) + 1;
      if (q.method === 'select') rows = rows.map((r) => Object.fromEntries(q.values.map((k) => [k, r[k]])));
    }
    return send(200, { total: rows.length, [name]: rows.slice(from, from + limit) });
  };
  if (p === 'users') return page(state.users, 'users');
  if (p === 'users/identities') return page(state.identities, 'identities');
  let m = /^users\/(\w+)$/.exec(p);
  if (m) { const u = state.users.find((x) => x.$id === m[1]); return u ? send(200, u) : send(404, { message: 'no user', code: 404 }); }
  if (p === 'storage/buckets/pos-images/files') return page(state.files, 'files');
  if ((m = /^storage\/buckets\/pos-images\/files\/(\w+)\/view$/.exec(p))) return send(200, state.files.find((f) => f.$id === m[1]).bytes);
  if ((m = /^databases\/(\w+)\/collections\/(\w+)\/documents(?:\/([\w.-]+))?$/.exec(p))) {
    const rows = state.db[m[1] + '/' + m[2]], found = rows && m[3] && rows.find((r) => r.$id === m[3]);
    return !rows || (m[3] && !found) ? send(404, { message: 'not found', code: 404 }) : m[3] ? send(200, found) : page(rows, 'documents');
  }
  return send(404, { message: 'unknown ' + p, code: 404 });
});

const link = (id) => 'https://sgp.cloud.appwrite.io/v1/storage/buckets/pos-images/files/' + id + '/view?project=p1&mode=admin';
const sale = (n, total) => ({ id: 'S' + n, receipt: 'R-' + n, createdAt: T2, total, lines: [{ id: 'P1', name: 'තේ 🍵', qty: 1, price: total }], payments: [] });
const business = (sales, more) => ({ ownerUid: 'u1', updatedAt: T2, payload: { sales, products: [{ id: 'P1', name: 'Tea', price: 100.1, image: link('pic1') }], settings: { logo: link('gone') }, ...more } });
const profile = (id) => state.db['ceylonry/app_documents'].find((r) => r.path === 'users' && r.docId === id);
const pos = (id) => state.db['pos/pos_documents'].find((r) => r.path === 'users/' + id + '/pos');
let lib, importAll, HASH;

test.before(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  Object.assign(process.env, { APPWRITE_ENDPOINT: 'http://127.0.0.1:' + server.address().port + '/v1', APPWRITE_API_KEY: 'made-up', PUBLIC_SITE_URL: 'https://one.example' });
  lib = require('../netlify/lib/appwrite'); ({ importAll } = require('../scripts/server/import-from-appwrite.cjs'));
  // the strength Appwrite uses, which is not ours
  const salt = crypto.randomBytes(16), b64 = (b) => b.toString('base64').replace(/=+$/, '');
  HASH = '$argon2id$v=19$m=2048,t=4,p=3$' + b64(salt) + '$' + b64(crypto.argon2Sync('argon2id', { message: 'old password 1', nonce: salt, parallelism: 3, tagLength: 32, memory: 2048, passes: 4 }));
  const user = (id, more) => ({ $id: id, $createdAt: T1, registration: T1, accessedAt: T2, name: 'Name ' + id, email: id + '@Example.com', status: true, hash: 'argon2', password: HASH, ...more });
  state.users = [user('u1'), user('u2', { password: '', hash: '' }), user('u3', { status: false }), ...Array.from({ length: 205 }, (_, i) => user('many' + i))]; // more than two pages
  state.identities = [{ $id: 'i1', userId: 'u1', provider: 'google', providerUid: 'g-1' }, { $id: 'i2', userId: 'u2', provider: 'google', providerUid: 'g-2' }, { $id: 'i3', userId: 'u3', provider: 'github', providerUid: 'x' }];
  state.files = [{ $id: 'pic1', name: 'u1__product.jpg', sizeOriginal: PNG.length, bytes: PNG }]; // named .jpg, but a PNG
  state.db['pos_admin/admins'] = [{ $id: 'a1', email: 'ann@ceylonrylabs.io', name: 'Ann', role: 'admin', passwordHash: 'scrypt$x', active: true, failedAttempts: 0, lockedUntil: '', lastLoginAt: T2, $permissions: [] }];
  state.db['pos_admin/audit_log'] = [1, 2].map((n) => ({ $id: 'l' + n, at: T2, adminEmail: 'ann@ceylonrylabs.io', action: 'step ' + n, target: null, detail: '' }));
  for (let i = 0; i < 205; i++) row('ceylonry/app_documents', 'users', 'many' + i, { email: 'many' + i + '@example.com' });
  row('ceylonry/app_documents', 'users', 'u1', { email: 'u1@example.com', plan: 'solo' }, { email: 'u1@example.com' });
  row('ceylonry/app_documents', 'platformConfig', 'main', { odd: 'x\u0000y' }, { $id: 'another-id', updatedAt: null, $updatedAt: '2026-12-01T04:00:00.000+00:00' }); // found by listing only
  row('ceylonry/app_documents', 'users/u1/pos', 'main', business([sale(9, 1)])); // the old copy: the one in the database "pos" counts
  row('pos/pos_documents', 'users/u1/pos', 'main', { __gz: zlib.gzipSync(JSON.stringify(business([sale(1, 100.1), sale(2, 250.25)]))).toString('base64') });
  // in pieces, as large documents are
  const text = JSON.stringify(business([sale(3, 7)], { note: 'x'.repeat(3000) })), parts = [text.slice(0, 1500), text.slice(1500)], chunk = (i) => sha('main\0chunk\0' + i + '\0v1');
  row('pos/pos_documents', 'users/u2/pos', 'main', { __chunkedDocument: true, chunkCount: 2, chunkVersion: 'v1' });
  parts.forEach((piece, i) => row('pos/pos_documents', 'users/u2/pos/__large_documents__/main', chunk(i), { chunk: piece }));
});
test.after(() => server.close());

test('only looking: everything is read, unreadable documents are named, a busy Appwrite is asked again', async () => {
  const broken = row('pos/pos_documents', 'users/u3/pos', 'main', { __chunkedDocument: true, chunkCount: 1, chunkVersion: 'lost' });
  state.busy = 3;
  const { report, problems } = await importAll(lib, null, { log() {}, wait: 1 });
  state.db['pos/pos_documents'].splice(state.db['pos/pos_documents'].indexOf(broken), 1);
  assert.deepEqual(problems.length, 1, problems.join("\n")); assert.match(problems[0], /users\/u3\/pos/);
  assert.equal(report.accounts, 208); assert.equal(report['accounts that use Google'], 2); assert.equal(report.documents, 210); assert.equal(report.sales, 3); assert.equal(report.pictures, 1);
  assert.equal(report['links to pictures that do not exist any more (left as they are)'], 2);
  assert.equal(state.writes, 0);
});

test('a wrong project or key stops before anything happens', async () => {
  const users = state.users; state.users = [];
  await assert.rejects(importAll(lib, null, { log() {}, wait: 1 }), /no accounts or no documents/);
  state.users = users;
});

test('the command: looks by default, and refuses to copy when customers already work on this server', async () => {
  const command = (args, env) => new Promise((done) => require('node:child_process').execFile(process.execPath, [path.join(__dirname, '../scripts/server/import-from-appwrite.cjs'), ...args], { env: { ...process.env, DATABASE_URL: '', ...env } }, (error, out, err) => done([error ? error.code : 0, out + err])));
  const [[code, text], [stopped, why], [noDatabase], [typo]] = await Promise.all([command([]), command(['--apply'], { DATABASE_URL: 'postgres://nowhere', STATE_DIRECTORY: '/nowhere', SCHEDULED_JOBS: 'on' }), command(['--apply']), command(['--aply'])]);
  assert.equal(code, 0, text); assert.match(text, /nothing was written[\s\S]*accounts: 208[\s\S]*No problems/);
  assert.equal(stopped, 1); assert.match(why, /SCHEDULED_JOBS is on/);
  assert.deepEqual([noDatabase, typo, state.writes], [1, 1, 0]);
});

const url = process.env.TEST_DATABASE_URL;
test('copying into a real PostgreSQL', { skip: !url && 'TEST_DATABASE_URL is not set' }, async (t) => {
  const { Pool } = require('pg');
  const wipe = new Pool({ connectionString: url, max: 1, idleTimeoutMillis: 0 }); // stays open: the lock keeps the other database tests waiting
  assert.match((await wipe.query('select current_database() as name')).rows[0].name, /_test$/);
  await wipe.query('select pg_advisory_lock(1)');
  await wipe.query('drop schema if exists pos, accounts, admin, import cascade; drop table if exists documents, images');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-'));
  const { pool, store } = await require('../scripts/server/pg-store.cjs').start({ ADMIN_EMAIL: lib.ADMIN_EMAIL, useStore() {} }, url, dir);
  t.after(async () => { await wipe.query('drop schema import cascade'); await pool.end(); await wipe.end(); fs.rmSync(dir, { recursive: true }); });
  const rows = async (sql, values) => (await pool.query(sql, values)).rows;
  const run = (site = 'https://one.example') => importAll(lib, { pool, store, site }, { log() {}, wait: 1 });

  await t.test('a database that is already in use is refused', async () => {
    await pool.query("insert into accounts.users (id, email) values ('x', 'x@example.com')");
    await assert.rejects(run(), /Use an empty database/);
    await pool.query('delete from accounts.users');
    assert.equal((await rows('select 1 from documents')).length, 0);
  });
  await t.test('everything arrives', async () => {
    const { report, problems } = await run();
    assert.deepEqual(problems, []);
    assert.equal(report['documents copied'], 209); assert.equal(report['businesses whose sales were compared'], 2);
    assert.deepEqual(await rows("select account_id, count(*)::int as n, sum(total)::text as total from pos.sales group by 1 order by 1"), [{ account_id: 'u1', n: 2, total: '350.35' }, { account_id: 'u2', n: 1, total: '7' }]);
    assert.equal((await store.get('users/u2/pos', 'main')).data.payload.note.length, 3000);
    assert.deepEqual((await store.get('platformConfig', 'main')).data, { odd: 'xy' });
    assert.deepEqual((await rows("select email, created_at, updated_at from documents where path = 'users' and doc_id = 'u1'"))[0], { email: 'u1@example.com', created_at: new Date(T1), updated_at: new Date(T2) }); // the original dates
    assert.equal(state.writes, 0);
  });
  await t.test('the old password and the Google link work, a switched-off account stays off', async () => {
    const accounts = require('../scripts/server/pg-accounts.cjs').createAccounts(pool, { adminEmail: lib.ADMIN_EMAIL });
    const signIn = (email, password) => accounts.handler({ httpMethod: 'POST', headers: { origin: 'https://one.example', 'content-type': 'application/json' }, body: JSON.stringify({ action: 'signIn', email, password }) });
    assert.equal((await signIn('u1@example.com', 'wrong password')).statusCode, 401);
    assert.equal((await signIn('u1@example.com', 'old password 1')).statusCode, 200);
    assert.notEqual((await signIn('u3@example.com', 'old password 1')).statusCode, 200);
    assert.deepEqual(await rows('select subject, user_id from accounts.google order by 1'), [{ subject: 'g-1', user_id: 'u1' }, { subject: 'g-2', user_id: 'u2' }]);
  });
  await t.test('pictures are on our server and the links point there; a link to a missing picture is left', async () => {
    const [image] = await rows('select * from images'), { payload } = (await store.get('users/u1/pos', 'main')).data;
    assert.deepEqual([image.owner_uid, image.kind, path.extname(image.name)], ['u1', 'product', '.png']);
    assert.deepEqual(fs.readFileSync(path.join(dir, 'images', image.name)), PNG);
    assert.equal(payload.products[0].image, 'https://one.example/images/' + image.name);
    assert.equal(payload.settings.logo, link('gone'));
  });
  await t.test('administrators and the audit log', async () => {
    assert.deepEqual(await rows('select id, email, password_hash, active, locked_until from admin.admins'), [{ id: 'a1', email: 'ann@ceylonrylabs.io', password_hash: 'scrypt$x', active: true, locked_until: null }]);
    assert.deepEqual((await rows('select action from admin.audit_log order by number')).map((r) => r.action), ['step 1', 'step 2']);
  });
  await t.test('again: nothing is copied twice, only changes and deletions come over', async () => {
    assert.equal((await run()).report['documents copied'], undefined);
    Object.assign(pos('u1'), { data: JSON.stringify(business([sale(1, 100.1), sale(2, 250.25), sale(4, 50)])), updatedAt: T3 });
    state.users = state.users.filter((u) => u.$id !== 'many0'); state.db['ceylonry/app_documents'] = state.db['ceylonry/app_documents'].filter((r) => r.docId !== 'many0');
    const { report, problems } = await run();
    assert.deepEqual(problems, []);
    assert.equal(report['documents copied'], 1); assert.equal(report['documents deleted in Appwrite since the last run'], 1); assert.equal(report['accounts deleted in Appwrite since the last run'], 1);
    assert.equal((await rows("select 1 from pos.sales where account_id = 'u1'")).length, 3);
    assert.equal((await rows('select 1 from images')).length, 1); assert.equal((await rows('select 1 from admin.audit_log')).length, 2);
  });
  await t.test('another address of the site: the picture links follow', async () => {
    const { report } = await run('https://two.example');
    assert.equal(report['documents copied'], 2);
    assert.match((await store.get('users/u1/pos', 'main')).data.payload.products[0].image, /^https:\/\/two\.example\/images\//);
  });
  await t.test('what was changed on our server is reported and left alone', async () => {
    await store.save('users', 'u1', { plan: 'changed here' }, { now: new Date().toISOString() });
    Object.assign(profile('u1'), { updatedAt: T3 });
    const { problems } = await run('https://two.example');
    assert.equal(problems.length, 1); assert.match(problems[0], /left alone: \["users","u1"\]/);
    assert.equal((await store.get('users', 'u1')).data.plan, 'changed here');
  });
  await t.test('sales that went missing here are noticed', async () => {
    await pool.query("delete from pos.sales where account_id = 'u2'");
    assert.match((await run('https://two.example')).problems.join(), /do not add up: \["users\/u2\/pos","main"\]/);
  });
});
