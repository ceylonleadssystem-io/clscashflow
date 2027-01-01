'use strict';
// scripts/server/pg-admin.cjs: the administration data on our own server, used through the real functions.
// Needs TEST_DATABASE_URL: an EMPTY database whose name ends in _test (it is wiped).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { Query, ID } = require('node-appwrite');

const url = process.env.TEST_DATABASE_URL;
test('administration data on our own server', { skip: !url && 'TEST_DATABASE_URL is not set' }, async (t) => {
  process.env.POS_ADMIN_TOKEN_SECRET = 'test-secret-'.padEnd(48, 'x');
  process.env.APPWRITE_API_KEY = 'a-key-that-must-never-be-used';
  const { Pool } = require('pg');
  const wipe = new Pool({ connectionString: url, max: 1, idleTimeoutMillis: 0 }); // stays open: the lock keeps the other database tests waiting
  assert.match((await wipe.query('select current_database() as name')).rows[0].name, /_test$/);
  await wipe.query('select pg_advisory_lock(1)');
  await wipe.query('drop schema if exists pos, accounts, admin cascade; drop table if exists documents, images');
  const lib = require('../netlify/lib/appwrite'), { start } = require('../scripts/server/pg-store.cjs');
  const { pool, store } = await start(lib, url), realFetch = globalThis.fetch, db = store.adminDb;
  const outside = []; globalThis.fetch = async (to) => { outside.push(String(to)); throw new Error('no outside calls in this test'); };
  t.after(async () => { globalThis.fetch = realFetch; lib.useStore(null); await pool.end(); await wipe.end(); });
  let ip = 0;
  const call = async (name, body, token, method = 'POST') => {
    const r = await require('../netlify/functions/' + name).handler({ httpMethod: method, headers: { 'x-nf-client-connection-ip': '10.1.0.' + ++ip, ...(token && { authorization: 'Bearer ' + token }) }, queryStringParameters: {}, body: JSON.stringify(body) });
    return [r.statusCode, JSON.parse(r.body)];
  };
  const login = (email, password) => call('pos-admin-login', { email, password });
  const addAdmin = (env) => promisify(execFile)(process.execPath, [path.join(__dirname, '../scripts/hash-admin-password.mjs')], { env: { PATH: process.env.PATH, DATABASE_URL: url, ADMIN_YES: '1', ADMIN_ROLE: 'admin', ADMIN_NAME: 'Boss', ...env }, timeout: 20000 });
  const [boss, pass] = ['boss@ceylonrylabs.io', 'made up password 1'];
  let token;

  await t.test('the script adds an administrator, who can sign in; nobody else can', async () => {
    assert.equal((await login(boss, pass))[0], 401);
    assert.match((await addAdmin({ ADMIN_EMAIL: boss, ADMIN_PASSWORD: pass })).stdout, /created administrator/);
    const [status, body] = await login(boss, pass);
    assert.equal(status, 200); assert.deepEqual([body.name, body.role], ['Boss', 'admin']); token = body.token;
    assert.equal((await login(boss, 'wrong'))[0], 401);
    const row = (await pool.query('select * from admin.admins')).rows[0];
    assert.equal(row.failed_attempts, 1); assert.ok(row.last_login_at instanceof Date); assert.match(row.password_hash, /^scrypt\$/);
    assert.deepEqual((await pool.query('select action from admin.audit_log order by number')).rows.map((r) => r.action), ['login-failed', 'login', 'login-failed']);
  });
  await t.test('five wrong passwords lock the account; a new password from the script opens it', async () => {
    for (let n = 0; n < 4; n++) await login(boss, 'wrong');
    assert.equal((await login(boss, pass))[0], 429);
    assert.match((await addAdmin({ ADMIN_EMAIL: boss, ADMIN_PASSWORD: pass + '2' })).stdout, /updated administrator/);
    assert.equal((await login(boss, pass + '2'))[0], 200);
  });
  await t.test('the feature board: more than one page of cards, moving, messages in order', async () => {
    const board = require('../netlify/functions/kanban-board/kanban-board');
    const issues = Array.from({ length: 130 }, (_, i) => ({ number: 130 - i, title: 'Feature ' + (130 - i), state: 'open', labels: [] }));
    board._deps.fetch = async (to) => ({ ok: true, json: async () => issues.slice((Number(/&page=(\d+)/.exec(to)[1]) - 1) * 100).slice(0, 100) });
    const on = (body) => call('kanban-board/kanban-board', body, token);
    assert.equal((await call('kanban-board/kanban-board', { action: 'kanbanList' }))[0], 401);
    let [status, body] = await on({ action: 'kanbanImport' });
    assert.equal(status, 200); assert.equal(body.added, 130); assert.equal(new Set(body.cards.map((c) => c.id)).size, 130);
    assert.equal((await on({ action: 'kanbanImport' }))[1].added, 0);
    assert.equal((await on({ action: 'kanbanMove', cardId: 'gh_7', status: 'progress' }))[1].card.status, 'progress');
    for (const message of ['first', 'second 🍵']) assert.equal((await on({ action: 'kanbanAddUpdate', cardId: 'gh_7', message }))[0], 200);
    [, body] = await on({ action: 'kanbanUpdates', cardId: 'gh_7' });
    assert.deepEqual(body.updates.map((u) => [u.message, u.author]), [['first', boss], ['second 🍵', boss]]);
    const card = (await on({ action: 'kanbanList' }))[1].cards.find((c) => c.id === 'gh_7');
    assert.deepEqual([card.issue, card.status, card.lastUpdateAt], [7, 'progress', body.updates[1].at]);
    assert.equal((await on({ action: 'kanbanMove', cardId: 'gh_999', status: 'done' }))[0], 404);
  });
  await t.test('kitchen display pairing', async () => {
    const pair = (body) => call('kds-pair', body), key = '123456', pairId = 'b'.repeat(24);
    assert.equal((await pair({ action: 'get', key }))[1].found, false);
    assert.equal((await pair({ action: 'offer', key, offer: 'v=0 offer', pairId }))[0], 200);
    assert.equal((await pair({ action: 'offer', key, offer: 'someone else' }))[0], 409);
    assert.deepEqual((await pair({ action: 'get', key }))[1], { ok: true, found: true, offer: 'v=0 offer', pairId });
    assert.equal((await pair({ action: 'answer', key, answer: 'v=0 answer' }))[0], 200);
    assert.equal((await pair({ action: 'answer', key, answer: 'again' }))[0], 409);
    assert.deepEqual((await pair({ action: 'status', key }))[1], { ok: true, answered: true, answer: 'v=0 answer' });
    assert.equal((await pair({ action: 'done', key }))[0], 200); assert.equal((await pair({ action: 'done', key }))[0], 200);
    await pair({ action: 'offer', key: pairId, offer: 'one' }); await pair({ action: 'offer', key: pairId, offer: 'two' });
    assert.equal((await pair({ action: 'get', key: pairId }))[1].offer, 'two');
    await pool.query("update admin.kds_pairs set created_at = now() - interval '11 minutes'");
    assert.equal((await pair({ action: 'get', key: pairId }))[1].found, false);
    assert.equal((await pool.query('select count(*)::int as n from admin.kds_pairs')).rows[0].n, 0);
    await pair({ action: 'offer', key, offer: 'left behind' });
    await pool.query("update admin.kds_pairs set created_at = now() - interval '2 hours'"); await db.cleanUp();
    assert.equal((await pool.query('select count(*)::int as n from admin.kds_pairs')).rows[0].n, 0);
  });
  await t.test('diagnostics: the administrator asks, the POS answers', async () => {
    const user = await store.accounts.users.create({ userId: 'shop1', email: 'shop@example.test', password: 'made-up-pass-1', name: 'Shop' });
    const pos = (await store.accounts.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ action: 'signIn', email: 'shop@example.test', password: 'made-up-pass-1' }) }));
    const cookie = [].concat(pos.headers['Set-Cookie'] || pos.multiValueHeaders['Set-Cookie'])[0].split(';')[0];
    const access = JSON.parse((await store.accounts.handler({ httpMethod: 'POST', headers: { cookie }, body: JSON.stringify({ action: 'token' }) })).body).jwt;
    assert.deepEqual(await call('pos-diagnostics', {}, access, 'GET'), [200, { ok: true, requested: false }]);
    const ask = (body) => call('pos-admin-diagnostics', { userId: user.$id, ...body }, token);
    assert.equal((await ask({ action: 'offer', requestId: 'r1', offer: 'sdp' }))[0], 200);
    assert.equal((await call('pos-diagnostics', {}, access, 'GET'))[1].requestId, 'r1');
    assert.equal((await call('pos-diagnostics', { action: 'answer', requestId: 'r1', answer: 'sdp back' }, access))[0], 200);
    assert.equal((await ask({ action: 'status' }))[1].answer, 'sdp back');
    assert.equal((await ask({ action: 'done' }))[0], 200); assert.equal((await ask({ action: 'status' }))[1].state, 'idle');
  });
  await t.test('the admin portal lists the accounts, and a switched-off administrator is out at once', async () => {
    await lib.upsertDocument('users', 'shop1', { email: 'shop@example.test', bizName: 'Shop', posBusinessName: 'Shop', product: 'pos' }, false);
    await lib.upsertDocument('users/shop1/pos', 'main', { ownerUid: 'shop1', payload: { settings: { business: 'Shop' }, products: [], sales: [] } }, false);
    const [status, body] = await call('pos-admin-data', { action: 'list' }, token);
    assert.equal(status, 200, JSON.stringify(body)); assert.match(JSON.stringify(body), /shop1/);
    const del = (more) => call('pos-admin-data', { userId: 'shop1', uid: 'shop1', ...more }, token);
    const [seen, preview] = await del({ action: 'previewDeleteAccount' });
    assert.equal(seen, 200, JSON.stringify(preview)); assert.deepEqual([preview.check.confirm, preview.check.counts.databaseRows], ['Shop', 1]);
    assert.equal((await del({ action: 'deleteAccount', confirmedReview: true, confirmedFinal: true, confirmBusiness: 'Other' }))[0], 400);
    const [gone, result] = await del({ action: 'deleteAccount', confirmedReview: true, confirmedFinal: true, confirmBusiness: 'Shop' });
    assert.equal(gone, 200, JSON.stringify(result)); assert.equal(result.result.clean, true);
    assert.equal(await lib.getDocument('users', 'shop1'), null);
    assert.equal((await pool.query("select count(*)::int as n from accounts.users where id = 'shop1'")).rows[0].n, 0);
    await pool.query('update admin.admins set active = false');
    assert.equal((await call('pos-admin-data', { action: 'list' }, token))[0], 403);
  });
  await t.test('wrong use is refused, text stays text, and Appwrite cannot be reached', async () => {
    await assert.rejects(db.getDocument('', 'users', 'x'), /not an administration table/);
    await assert.rejects(db.createDocument('', 'audit_log', ID.unique(), { 'at) values (1); --': 1 }), /unknown column/);
    await assert.rejects(db.listDocuments('', 'admins', [Query.contains('email', ['x'])]), /not supported/);
    await assert.rejects(db.deleteDocument('', 'admins', "x' or '1'='1"), { code: 404, type: 'document_not_found' });
    await assert.rejects(db.createDocument('', 'admins', ID.unique(), { email: boss, passwordHash: 'x' }), { code: 409 });
    assert.deepEqual((await db.listDocuments('', 'audit_log', [Query.orderDesc('at'), Query.limit(2)])).documents.length, 2);
    assert.throws(() => lib.serverClient(), /not used on this server/);
    assert.deepEqual(outside, []);
  });
});
