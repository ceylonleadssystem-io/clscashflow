'use strict';
// scripts/server/images.cjs: pictures on our own server. Needs TEST_DATABASE_URL: an EMPTY database whose name ends in _test (it is wiped).
// With CADDY_TEST_URL and CADDY_TEST_ROOT it also reads the picture through a running Caddy.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const asUrl = (buffer, type = 'image/png') => 'data:' + type + ';base64,' + buffer.toString('base64');
const url = process.env.TEST_DATABASE_URL;

test('pictures on our own server', { skip: !url && 'TEST_DATABASE_URL is not set' }, async (t) => {
  const { Pool } = require('pg');
  const wipe = new Pool({ connectionString: url, max: 1, idleTimeoutMillis: 0 }); // stays open: the lock keeps the other database tests waiting
  assert.match((await wipe.query('select current_database() as name')).rows[0].name, /_test$/);
  await wipe.query('select pg_advisory_lock(1)');
  await wipe.query('drop schema if exists pos, accounts cascade; drop table if exists documents, images');
  const root = process.env.CADDY_TEST_ROOT || fs.mkdtempSync(path.join(os.tmpdir(), 'pictures-')), folder = path.join(root, 'images');
  const lib = require('../netlify/lib/appwrite'), { start } = require('../scripts/server/pg-store.cjs');
  const fn = require('../netlify/functions/appwrite-files'), realUser = fn._deps.user;
  const { pool, store } = await start(lib, url, root);
  t.after(async () => { lib.useStore(null); fn._deps.user = realUser; await pool.end(); await wipe.end(); if (!process.env.CADDY_TEST_ROOT) fs.rmSync(root, { recursive: true }); });

  let uid = 'u1';
  fn._deps.user = async () => uid && { id: uid };
  const upload = async (data, kind = 'product') => { const r = await fn.handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify({ action: 'upload', kind, data }) }); return [r.statusCode, JSON.parse(r.body)]; };
  const files = () => fs.readdirSync(folder).sort();

  await t.test('an upload is stored unchanged, under a random name, with its owner', async () => {
    const [status, body] = await upload(asUrl(PNG), 'logo');
    assert.equal(status, 200);
    assert.match(body.url, /^https:\/\/[^/]+\/images\/[0-9a-f-]{36}\.png$/);
    assert.deepEqual(fs.readFileSync(path.join(folder, body.id)), PNG);
    assert.deepEqual((await pool.query('select name, owner_uid, kind, bytes from images')).rows, [{ name: body.id, owner_uid: 'u1', kind: 'logo', bytes: PNG.length }]);
  });
  await t.test('refused: signed out, not really a picture, wrong type, too large; nothing is left behind', async () => {
    const before = files();
    uid = null; assert.equal((await upload(asUrl(PNG)))[0], 401); uid = 'u1';
    assert.equal((await upload(asUrl(Buffer.from('<script>alert(1)</script>'))))[0], 400);
    assert.equal((await upload(asUrl(PNG, 'image/jpeg')))[0], 400);
    assert.equal((await upload(asUrl(PNG, 'image/svg+xml')))[0], 400);
    assert.equal((await upload(asUrl(Buffer.concat([PNG, Buffer.alloc(1500000)]))))[0], 413);
    assert.deepEqual(files(), before);
  });
  await t.test('an account has a limit; another account is not affected; a failed save leaves no file', async () => {
    const { createImages } = require('../scripts/server/images.cjs');
    const small = createImages(pool, { dir: folder, site: () => 'https://x.test', maxAccountBytes: PNG.length * 2 });
    await small.add('u9', 'product', 'png', PNG); await small.add('u9', 'product', 'png', PNG);
    await assert.rejects(small.add('u9', 'product', 'png', PNG), { statusCode: 413 });
    await small.add('u8', 'product', 'png', PNG);
    const before = files();
    await assert.rejects(small.add(null, 'product', 'png', PNG)); // the database refuses a picture without an owner
    assert.deepEqual(files(), before);
    await assert.rejects(createImages(pool, { site: () => 'https://x.test' }).add('u9', 'product', 'png', PNG), { statusCode: 503 });
  });
  await t.test('Caddy serves it', { skip: !process.env.CADDY_TEST_URL && 'CADDY_TEST_URL is not set' }, async () => {
    const [, body] = await upload(asUrl(PNG)), at = (p) => fetch(process.env.CADDY_TEST_URL + p);
    const r = await at('/images/' + body.id);
    assert.equal(r.status, 200);
    assert.deepEqual(Buffer.from(await r.arrayBuffer()), PNG);
    assert.equal(r.headers.get('content-type'), 'image/png');
    assert.equal(r.headers.get('access-control-allow-origin'), '*');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('cache-control'), /immutable/);
    fs.writeFileSync(path.join(root, 'private.txt'), 'no');
    for (const p of ['/images/', '/images/none.png', '/images/..%2fprivate.txt', '/images/%2e%2e/private.txt']) { const miss = await at(p); assert.equal(miss.status, 404, p); assert.doesNotMatch(miss.headers.get('cache-control') || '', /immutable/, p); }
  });
  await t.test('deleting an account removes its pictures and documents, and nobody else\'s', async () => {
    const { createPurger, realDeps } = require('../netlify/lib/account-purge');
    const owner = async (email) => (await store.accounts.users.create({ userId: lib.newId('user'), email, password: 'made-up-pass-1', name: 'Test' })).$id;
    const [gone, stays] = [await owner('gone@example.test'), await owner('stays@example.test')], links = {};
    for (const id of [gone, stays]) {
      uid = id; links[id] = (await upload(asUrl(PNG)))[1];
      await lib.upsertDocument('users', id, { posBusinessName: 'Shop' }, false);
      await lib.upsertDocument('users/' + id + '/team', 't1', { ownerUid: id }, false);
    }
    // a link to somebody else's picture in the own data must not delete that picture
    await lib.upsertDocument('users/' + gone + '/pos', 'main', { ownerUid: gone, payload: { products: [{ id: 'P1', name: 'Tea', image: links[gone].url }, { id: 'P2', name: 'Cake', image: links[stays].url }] } }, false);
    const purger = createPurger(realDeps(lib)), found = await purger.inventory(gone);
    assert.deepEqual([found.counts.databaseRows, found.counts.images, found.counts.products], [2, 1, 2]);
    const result = await purger.purge(gone);
    assert.deepEqual(result.remaining, { databaseRows: 0, profile: 0, images: 0, paymentRecords: 0 });
    assert.equal(result.clean, true);
    assert.equal(files().includes(links[gone].id), false);
    assert.equal((await pool.query('select count(*)::int as n from pos.products where account_id = $1', [gone])).rows[0].n, 0);
    assert.equal(files().includes(links[stays].id), true);
    assert.ok(await lib.getDocument('users/' + stays + '/team', 't1'));
    assert.ok(await lib.getDocument('users', stays));
  });
});
