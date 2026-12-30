// The readable tables: the real setup script and the real copy job, against a stand-in Appwrite server. All data is made up.
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { fakeAppwrite } = require('./fake-appwrite');

const run = promisify(execFile), aw = fakeAppwrite();
let lib, copy, tables, scheduled, env;
const setup = () => run(process.execPath, [path.join(__dirname, '../scripts/setup-readable-db.mjs')], { env });
const job = (options) => copy.runCopy(copy.realDeps(lib), options);
const save = (uid, payload) => lib.upsertDocument('users/' + uid + '/pos', 'main', { payload }, false);

test.before(async () => {
  const endpoint = await aw.start();
  env = Object.assign({}, process.env, { APPWRITE_ENDPOINT: endpoint, APPWRITE_API_KEY: 'test' });
  Object.assign(process.env, { APPWRITE_ENDPOINT: endpoint, APPWRITE_API_KEY: 'test' });
  const text = (size) => ({ type: 'string', size });
  const store = () => ({ indexes: new Set(), documents: new Map(), attributes: new Map(Object.entries({ path: text(512), docId: text(128), data: text(1000000), ownerUid: text(64), email: text(320), createdAt: text(40), updatedAt: text(40) })) });
  aw.dbs.set('pos', new Map([['pos_documents', store()]]));
  aw.dbs.set('ceylonry', new Map([['app_documents', store()]]));
  lib = require('../netlify/lib/appwrite');
  tables = require('../netlify/lib/readable-tables');
  copy = require('../netlify/lib/readable-copy');
  scheduled = require('../netlify/functions/readable-copy-scheduled');
});
test.after(() => aw.server.close());

const T = '2026-12-22T14:15:00.000Z'; // 19:45 in Sri Lanka
const sale = (id, more) => ({ id, receipt: 'ORD-' + id, createdAt: T, status: 'completed', payment: 'Cash', staffId: 'u1', locationId: 'l1', total: 1080, cost: 400, profit: 680, orderChannel: 'Dine-in', orderReference: 'Table 4', customerName: 'නිමල් 🍵',
  lines: [
    { name: 'Tea', category: 'Drinks', price: 250, cost: 100, qty: 4, modifiers: [{ groupName: 'Size', optionName: 'Large', price: 50 }] },
    { name: 'Service Charge', price: 100, qty: 1, isServiceCharge: true }, { name: 'VAT', code: 'TAX', price: 80, qty: 1, isServiceCharge: true }, { name: 'Discount', price: -100, qty: 1, isDiscount: true }
  ], ...more });
const shop = (more) => ({
  settings: { business: 'Sample Cafe', businessType: 'restaurant', ownerAuth: { hash: 'SECRET-OWNER' }, ceyloKey: 'SECRET-KEY' },
  users: [{ id: 'u1', name: 'Kamala', role: 'cashier', pin: '4821-SECRET' }], locations: [{ id: 'l1', name: 'Main' }, { id: 'l2', name: 'Branch' }],
  sales: [sale('1'), sale('2', { payment: 'Split', payments: [{ method: 'Cash', amount: 500 }, { method: 'Card', amount: 580 }] })],
  openOrders: [{ id: 'o1', orderNumber: 'ORD-9', orderReference: 'Table 2', status: 'open', openedAt: T, staffId: 'u1', locationId: 'l1', lines: [{ name: 'Tea', price: 250, qty: 2 }, { name: 'Bun', price: 80, qty: 1 }] }],
  products: [{ id: 'p1', name: 'Tea', price: 250, cost: 100, category: 'Drinks', createdAt: T, image: 'data:image/png;base64,AAAA' }],
  inventory: [{ id: 'i1', name: 'Milk', unit: 'l', qty: 7, reorder: 2, locationQuantities: { l1: 5, l2: 2 } }, { id: 'i2', name: 'Sugar', unit: 'kg', qty: 3 }],
  stockMovements: [{ id: 'm1', itemName: 'Milk', at: T, change: -1, balance: 5, reason: 'Wastage', userId: 'u1', locationId: 'l1' }],
  customers: [{ id: 'c1', name: 'නිමල්', phone: '0770000000' }],
  timeEntries: [{ id: 't1', userId: 'u1', clockIn: '2026-12-22T03:00:00.000Z', clockOut: '2026-12-22T11:30:00.000Z', breaks: [{ start: '2026-12-22T06:00:00.000Z', end: '2026-12-22T06:30:00.000Z' }] }],
  cashShifts: [{ id: 's1', userId: 'u1', openedAt: T, status: 'closed', openingCash: 1000, netCashSales: 500, expectedCash: 1500, actualCash: 1450, variance: -50 }], ...more });

test('does nothing before the database has been created', async () => {
  await save('biz1', shop());
  assert.deepEqual(await job(), { skipped: 'no-database' });
});

test('the setup script creates every table and column, and can be run again', async () => {
  let n = 0;
  aw.drop = () => ++n % 60 === 0; // a poor connection must not stop it halfway
  const first = (await setup()).stdout;
  aw.drop = null;
  assert.match(first, /trying again/);
  assert.match(first, /Done\./);
  const again = (await setup()).stdout;
  assert.doesNotMatch(again, /created/);
  for (const [id, t] of Object.entries(tables.TABLES)) assert.deepEqual([...aw.dbs.get('pos_readable').get(id).attributes.keys()], Object.keys(t.columns));
  // text columns share 64 KB per row, four bytes per character
  for (const t of Object.values(tables.TABLES)) assert.ok(Object.values(t.columns).filter(Number).reduce((a, b) => a + b, 0) * 4 < 60000);
});

test('copies a business into readable rows', async () => {
  const res = await scheduled.handler();
  assert.equal(res.statusCode, 200);
  const s = aw.rows('sales').find((r) => r.sourceId === '1');
  const { $id, ...row } = s;
  assert.deepEqual(row, { business: 'Sample Cafe', date: '2026-12-22', time: '19:45', receipt: 'ORD-1', status: 'completed', customer: 'නිමල් 🍵', customerPhone: '', payment: 'Cash', paymentDetails: '', items: 4, itemsTotal: 1000, discount: 100, serviceCharge: 100, tax: 80, originalTotal: 1080, refunded: 0, total: 1080, cost: 400, profit: 680, channel: 'Dine-in', reference: 'Table 4', staff: 'Kamala', location: 'Main', reason: '', businessId: 'biz1', sourceId: '1' });
  assert.equal(row.itemsTotal - row.discount + row.serviceCharge + row.tax, row.total);
  assert.equal(aw.rows('sales').find((r) => r.sourceId === '2').paymentDetails, 'Cash 500, Card 580');
  const item = aw.rows('sale_items');
  assert.equal(item.length, 2); // the discount, service and tax lines are not items
  assert.deepEqual([item[0].item, item[0].options, item[0].quantity, item[0].lineTotal, item[0].cost], ['Tea', 'Large', 4, 1000, 400]);
  const order = aw.rows('orders')[0];
  assert.deepEqual([order.items, order.total, order.opened, order.closed], ['2 x Tea, 1 x Bun', 580, '2026-12-22 19:45', '']);
  assert.deepEqual(aw.rows('stock').map((r) => [r.item, r.location, r.quantity]).sort(), [['Milk', 'Branch', 2], ['Milk', 'Main', 5], ['Sugar', '', 3]]);
  assert.deepEqual([aw.rows('staff_hours')[0].hoursWorked, aw.rows('staff_hours')[0].breakMinutes, aw.rows('staff_hours')[0].clockIn], [8, 30, '2026-12-22 08:30']);
  assert.equal(aw.rows('cash_shifts')[0].difference, -50);
  assert.deepEqual([aw.rows('products').length, aw.rows('customers').length, aw.rows('stock_movements')[0].reason], [1, 1, 'Wastage']);
  assert.equal(aw.rows('businesses')[0].sales, 2);
  assert.doesNotMatch(JSON.stringify([...aw.dbs.get('pos_readable').values()].map((c) => [...c.documents.values()])), /SECRET|base64/); // no PIN, sign-in, key or picture
});

test('an unchanged business costs no write, a change writes only its own rows, a deleted sale disappears', async () => {
  aw.calls.rowsWritten = 0;
  assert.equal((await job()).copied, 0);
  assert.equal(aw.calls.rowsWritten, 0);
  const next = shop();
  next.sales[0] = sale('1', { status: 'refunded', total: 0, originalTotal: 1080, refunds: [{ amount: 1080 }], refundReason: 'cold' });
  next.sales.splice(1, 1, sale('3'));
  await save('biz1', next);
  const r = await job();
  assert.deepEqual([r.copied, r.written, r.removed], [1, 4, 2]); // sales 1 and 3 with their item; sale 2 and its item
  assert.deepEqual(aw.rows('sales').map((x) => [x.sourceId, x.status, x.refunded, x.total, x.reason]).sort(), [['1', 'refunded', 1080, 0, 'cold'], ['3', 'completed', 0, 1080, '']]);
});

test('the POS document is left exactly as it was', async () => {
  const before = JSON.stringify(aw.rows('pos_documents', 'pos'));
  await save('biz2', shop({ settings: { business: 'Other Shop' } }));
  const saved = JSON.stringify(aw.rows('pos_documents', 'pos'));
  assert.notEqual(before, saved);
  await job();
  assert.equal(JSON.stringify(aw.rows('pos_documents', 'pos')), saved);
  assert.equal(aw.rows('sales').filter((r) => r.businessId === 'biz2').length, 2); // same row ids as biz1, still its own rows
  assert.equal(aw.rows('sales').filter((r) => r.businessId === 'biz1').length, 2);
});

test('sales kept in monthly documents are copied too', async () => {
  const { sales, ...rest } = shop({ settings: { business: 'Monthly' }, salesSplit: 1 });
  await lib.upsertDocument('users/biz3/pos/main/sales', '2026-12', { rows: sales }, false);
  await save('biz3', rest);
  await job();
  assert.equal(aw.rows('sales').filter((r) => r.businessId === 'biz3').length, 2);
});

test('a failed or cut-off run is finished by the next one, without duplicates or leftovers', async () => {
  const many = shop({ settings: { business: 'Busy' }, sales: Array.from({ length: 1300 }, (_, i) => sale('b' + i)) });
  await save('biz4', many);
  aw.fail = (method, table) => method === 'PUT' && table === 'sale_items';
  assert.equal((await job()).failed, 1);
  aw.fail = null;
  assert.equal(aw.rows('businesses').find((r) => r.businessId === 'biz4').sourceStamp, ''); // not reported as copied
  await save('biz4', { ...many, sales: many.sales.slice(10) }); // ten sales that were already written are deleted meanwhile
  const deps = copy.realDeps(lib);
  let t = 0, puts = 0;
  const slow = { ...deps, now: () => t, putRows: async (...a) => { await deps.putRows(...a); if (++puts === 1) t = 1e6; } };
  assert.equal((await copy.runCopy(slow, { budgetMs: 1000 })).left, 1);
  const last = await job();
  assert.deepEqual([last.copied, last.left, last.failed], [1, 0, 0]);
  assert.equal(aw.rows('sales').filter((r) => r.businessId === 'biz4').length, 1290);
  assert.equal(aw.rows('sale_items').filter((r) => r.businessId === 'biz4').length, 1290);
});

test('one unreadable business does not stop the others', async () => {
  await save('bad', shop()); await save('good', shop());
  aw.rows('pos_documents', 'pos').find((r) => r.path === 'users/bad/pos').data = '{"__gz":"bm90IGd6aXA="}';
  const r = await job();
  assert.deepEqual([r.copied, r.failed], [1, 1]);
});

test('the rows of a deleted account are removed; an empty listing removes nothing', async () => {
  const deps = copy.realDeps(lib), total = aw.rows('sales').length;
  await copy.runCopy({ ...deps, sourceStamps: async () => new Map() });
  assert.equal(aw.rows('sales').length, total);
  await lib.deleteDocument('users/biz4/pos', 'main');
  assert.equal((await job()).deleted, 1);
  for (const table of Object.keys(tables.TABLES)) assert.equal(aw.rows(table).filter((r) => r.businessId === 'biz4').length, 0, table);
  assert.equal(aw.rows('app_documents', 'ceylonry').filter((r) => r.path.startsWith('users/biz4/')).length, 0);
  assert.ok(aw.rows('sales').some((r) => r.businessId === 'biz1'));
});
