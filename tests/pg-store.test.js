'use strict';
// scripts/server/pg-store.cjs: a document comes back exactly as it was saved, and the POS data sits in readable columns.
// The first tests need no database. The others run with TEST_DATABASE_URL set to an EMPTY database whose name ends in _test (it is wiped).
const test = require('node:test');
const assert = require('node:assert/strict');
const { TABLES, split, join, places, storable, createStore, start } = require('../scripts/server/pg-store.cjs');

const json = (v) => JSON.parse(JSON.stringify(v));
const sale = (n, more) => ({ id: 'S' + n, receipt: 'R-' + n, createdAt: '2026-12-30T04:00:00.000Z', date: '2026-12-30', payment: 'Split', total: 1250.5, cost: 0.1, status: 'completed',
  lines: [{ id: 'P1', name: 'තේ 🍵 "milk"', qty: 2, price: 600.25, code: '', modifiers: [{ optionName: 'Large', price: 50 }], note: 'less sugar' }, { name: 'Tax', code: 'TAX', qty: 1, price: 50 }],
  payments: [{ method: 'Cash', amount: 1000, paid: true }, { method: 'Card', amount: 250.5, paid: true }], ...more });
// everything that does not fit a column nicely
const workspace = () => json({ ownerUid: 'u1', updatedAt: '2026-12-30T05:00:00.000Z', payload: {
  sales: [sale(3), sale(2, { lines: [], payments: [], refunds: [{ id: 'f1', amount: 10, at: '2026-12-30T06:00:00.000Z' }] }), sale(1, { total: '900', cost: null, voidAt: '', createdAt: '2026-12-30 09:30', newField: { a: [1, null] }, lines: null, payments: ['odd'] })],
  products: [{ id: 'P1', name: 'Tea', price: 600.25, recipe: { z: 1, a: 2 }, trackStock: false, stock: 0 }, { id: 7, name: 7, price: 'free', trackStock: 'yes' }, { name: 'no id' }, { id: '', name: 'empty id' }, { id: null }, { id: 'P1', name: 'same id' }, {}],
  customers: [], users: [{ id: 'U1', name: 'Ann', pin: '0042', active: true }], categories: ['Drinks', 'Food'], suppliers: 'not a list', vehicles: ['text'], locationAudit: [{ id: 'a', at: '0000-01-01T00:00:00.000Z' }, { id: 'b', at: '9999-99-99' }],
  timeEntries: [{ id: 't', clockIn: '2026-12-30T04:00:00+05:30', clockOut: null, breaks: [] }], commissionPayments: [{ id: 'c', from: '2026-12-01', to: '2026-12-31', amount: 1e-7 }],
  openOrders: [{ id: 'O1', orderNumber: '12', status: 'open', lines: [{ id: 'P1', qty: 0.333, price: 99999999999.99 }] }], settings: { business: 'Café', features: { b: 1, a: 2 } }, syncMeta: { settings: {} }, deletedIds: { sales: ['x'] }, nextOrderSequence: 9 } });

test('splitting a business into rows and joining them gives the same document', () => {
  const data = workspace(), { document, lists } = split(data), before = json(data);
  const back = join(json(document), (t) => {
    const items = json(lists.get(t.list));
    return { rows: items.map((i) => ({ id: i.id, ...i.row })), children: new Map(t.children.map((c, n) => [c.name, new Map(items.filter((i) => i.children.some((k) => k.child.name === c.name) && i.children.find((k) => k.child.name === c.name).rows.length).map((i) => [i.id, i.children.find((k) => k.child.name === c.name).rows]))])) };
  });
  assert.deepEqual(json(back), before);
  assert.deepEqual(data, before); // the caller's own data is not touched
  assert.deepEqual(document.payload.sales, { $table: 'sales' });
});

test('a new row gets a place without moving the others; an impossible order is numbered again', () => {
  const old = new Map([['a', 1], ['b', 2], ['c', 3]]);
  assert.deepEqual(places(['n', 'a', 'b', 'c'], old), [0, 1, 2, 3]);
  assert.deepEqual(places(['a', 'b', 'c', 'n', 'm'], old), [1, 2, 3, 4, 5]);
  const between = places(['a', 'x', 'y', 'b', 'c'], old);
  assert.ok(between[0] === 1 && between[1] > 1 && between[2] > between[1] && between[2] < 2 && between[3] === 2);
  assert.deepEqual(places(['c', 'a'], old), [1, 2]);
  assert.deepEqual(places([], old), []);
});

test('text PostgreSQL cannot hold is repaired, other text is not touched', () => {
  const fine = { a: 'අ🍵', b: '\\u0000' };
  assert.deepEqual(storable(fine), fine);
  assert.deepEqual(storable({ a: 'x\0y', b: ['\ud83c'] }), { a: 'xy', b: ['\ufffd'] });
});

const url = process.env.TEST_DATABASE_URL;
test('with a real PostgreSQL', { skip: !url && 'TEST_DATABASE_URL is not set' }, async (t) => {
  const { Pool } = require('pg');
  const wipe = new Pool({ connectionString: url, max: 1, idleTimeoutMillis: 0 }); // stays open: the lock keeps the other database test waiting
  assert.match((await wipe.query('select current_database() as name')).rows[0].name, /_test$/);
  await wipe.query('select pg_advisory_lock(1)');
  await wipe.query('drop schema if exists pos, accounts cascade; drop table if exists documents, images');
  const lib = require('../netlify/lib/appwrite');
  const { pool, store } = await start(lib, url);
  t.after(async () => { lib.useStore(null); await pool.end(); await wipe.end(); });
  const rows = async (sql, values) => (await pool.query(sql, values)).rows, POS = 'users/u1/pos';
  const save = (data, uid) => store.save('users/' + (uid || 'u1') + '/pos', 'main', data, { now: new Date().toISOString(), ownerUid: uid || 'u1', email: null });

  await t.test('everything comes back exactly, and setting up again changes nothing', async () => {
    const saved = await lib.upsertDocument(POS, 'main', workspace(), false);
    await store.migrate();
    const doc = await lib.getDocument(POS, 'main');
    assert.deepEqual(json(doc.data), workspace());
    assert.equal(JSON.stringify(doc.data.payload.settings), JSON.stringify(workspace().payload.settings)); // also the order of the keys
    assert.equal(doc.stamp, saved.stamp);
    assert.deepEqual(await lib.getDocumentStamp(POS, 'main'), { exists: true, stamp: saved.stamp, path: POS, id: 'main', ownerUid: 'u1' });
    assert.deepEqual([...await lib.listStamps(POS)], [['main', saved.stamp]]);
  });
  await t.test('the values are in columns', async () => {
    const [s] = await rows("select receipt, total::text, created_at, extra from pos.sales where account_id = 'u1' and id = 'S3'");
    assert.deepEqual([s.receipt, s.total, s.created_at.toISOString(), s.extra], ['R-3', '1250.5', '2026-12-30T04:00:00.000Z', null]);
    assert.deepEqual((await rows("select name, qty::text, price::text from pos.sale_lines where parent_id = 'S3' order by line")).map(Object.values), [['තේ 🍵 "milk"', '2', '600.25'], ['Tax', '1', '50']]);
    assert.deepEqual((await rows("select method, amount::float8 as amount from pos.sale_payments where parent_id = 'S3' order by line")).map(Object.values), [['Cash', 1000], ['Card', 250.5]]);
    assert.ok(!(await rows('select data::text as d from documents'))[0].d.includes('R-3'));
  });
  await t.test('only what changed is written', async () => {
    const data = workspace();
    assert.equal(await save(data), 0);
    data.payload.sales.unshift(sale(4)); data.payload.sales[1].status = 'refunded'; data.payload.sales[1].lines.pop(); data.payload.sales.pop();
    assert.equal(await save(data), 2);
    assert.deepEqual(json((await lib.getDocument(POS, 'main')).data), json(data));
    assert.equal((await rows("select 1 from pos.sale_lines where parent_id = 'S3'")).length, 1);
  });
  await t.test('businesses stay apart, and deleting one leaves nothing of it', async () => {
    await save(workspace(), 'u2');
    await lib.deleteDocument(POS, 'main');
    assert.equal(await lib.getDocument(POS, 'main'), null);
    for (const x of [...TABLES.values()].flatMap((k) => [k, ...k.children])) assert.equal((await rows(`select 1 from pos."${x.name}" where account_id = 'u1'`)).length, 0, x.name);
    assert.deepEqual(json((await lib.getDocument('users/u2/pos', 'main')).data), workspace());
  });
  await t.test('a failed save changes nothing', async () => {
    const before = await lib.getDocument('users/u2/pos', 'main'), data = workspace();
    data.payload.sales = [sale(9)];
    await pool.query('alter table pos.sale_payments add constraint stop check (parent_id <> \'S9\')');
    await assert.rejects(save(data, 'u2'));
    await pool.query('alter table pos.sale_payments drop constraint stop');
    assert.deepEqual(await lib.getDocument('users/u2/pos', 'main'), before);
  });
  await t.test('saves at the same moment follow one another, and a reader never sees half of one', async () => {
    const version = (n) => { const d = workspace(); d.payload.nextOrderSequence = n; d.payload.sales = Array.from({ length: 50 }, (_, i) => sale(n * 1000 + i)); return d; };
    await save(version(1), 'u3');
    const reads = Array.from({ length: 12 }, () => lib.getDocument('users/u3/pos', 'main'));
    await Promise.all([2, 3, 4, 5].map((n) => save(version(n), 'u3')).concat(reads));
    for (const doc of [...await Promise.all(reads), await lib.getDocument('users/u3/pos', 'main')]) assert.deepEqual(json(doc.data), version(doc.data.payload.nextOrderSequence));
  });
  await t.test('ordinary documents: merge, removed fields, filters, order, limit', async () => {
    await lib.upsertDocument('users', 'u1', { email: 'a@example.test', name: 'A', old: 1 }, false);
    await lib.upsertDocument('users', 'u1', { name: 'B', old: { __delete: true } }, true);
    assert.deepEqual((await lib.getDocument('users', 'u1')).data, { email: 'a@example.test', name: 'B' });
    assert.deepEqual((await rows("select email, owner_uid from documents where path = 'users' and doc_id = 'u1'"))[0], { email: 'a@example.test', owner_uid: 'u1' });
    const notes = lib.appwriteAdmin().firestore().collection('notes');
    for (const n of [2, 3, 1]) await notes.doc('n' + n).set({ n, kind: n > 1 ? 'big' : 'small' });
    assert.deepEqual((await notes.where('kind', '==', 'big').orderBy('n', 'desc').limit(1).get()).docs.map((d) => d.data().n), [3]);
    assert.equal((await notes.doc('none').get()).exists, false);
    // text that looks like SQL is only text
    await lib.upsertDocument("x'; drop table documents; --", "y'", { a: "z'" }, false);
    assert.deepEqual((await lib.getDocument("x'; drop table documents; --", "y'")).data, { a: "z'" });
  });
  await t.test('the document endpoint works on it: two devices, each with its own sale', async () => {
    const Module = require('node:module'), file = require.resolve('../netlify/functions/appwrite-docs'), real = lib.getUserFromEvent;
    lib.getUserFromEvent = async () => ({ id: 'u5', email: 'o@example.test' }); delete Module._cache[file];
    const { handler } = require(file); lib.getUserFromEvent = real;
    const call = async (body) => { const r = await handler({ httpMethod: 'POST', headers: {}, body: JSON.stringify(body) }); return [r.statusCode, r.isBase64Encoded ? null : JSON.parse(r.body)]; };
    const push = (n) => call({ action: 'set', path: 'users/u5/pos', id: 'main', data: { ownerUid: 'u5', payload: { sales: [sale(n)], settings: { business: 'Two' } } } });
    assert.equal((await push(1))[0], 200); assert.equal((await push(2))[0], 200);
    const [status, got] = await call({ action: 'get', path: 'users/u5/pos', id: 'main' });
    assert.equal(status, 200);
    assert.deepEqual(got.doc.data.payload.sales, [sale(1), sale(2)]);
    assert.equal((await call({ action: 'get', path: 'users/u2/pos', id: 'main' }))[0], 403); // another business
  });
  await t.test('a business with 20,000 sales', async () => {
    const data = workspace(); data.payload.sales = Array.from({ length: 20000 }, (_, i) => sale(i));
    const time = async (name, work) => { const at = Date.now(), out = await work(); t.diagnostic(name + ': ' + (Date.now() - at) + ' ms'); return out; };
    t.diagnostic('size: ' + Math.round(JSON.stringify(data).length / 1e6) + ' MB');
    await time('first save', () => save(data, 'u4'));
    data.payload.sales.unshift(sale('new'));
    assert.equal(await time('save with one new sale', () => save(data, 'u4')), 1);
    const doc = await time('read', () => lib.getDocument('users/u4/pos', 'main'));
    assert.deepEqual(json(doc.data), json(data));
  });
});
