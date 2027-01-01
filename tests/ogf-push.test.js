const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const push = require('../netlify/lib/ogf-push');

// ---- a stand-in for the mall's server: the login and the POS-02 import, with the checks of the spec
const CLIENT = { id: 'CCB1-PS-23-00000039', secret: 's3cret+/=' };
const mall = { batches: [], tokens: 0, behavior: {} };
const server = http.createServer(async (req, res) => {
  let body = '';
  for await (const c of req) body += c;
  const send = (status, json) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(json)); };
  if (req.url === '/connect/token') {
    mall.tokens++;
    const f = new URLSearchParams(body);
    if (f.get('grant_type') !== 'client_credentials' || f.get('client_id') !== (mall.behavior.clientId || CLIENT.id) || f.get('client_secret') !== CLIENT.secret) return send(400, { error: 'invalid_client' });
    return send(200, { token_type: 'Bearer', access_token: 'tok-1', expires_in: 3600 });
  }
  if (req.url === '/api/possale/importpossaleswithitems') {
    if (mall.behavior.down) return send(500, { error: 'boom' });
    if (req.headers.authorization !== 'Bearer tok-1') return send(401, {});
    const b = JSON.parse(body);
    const problems = [];
    if (b.AppCode !== 'POS-02') problems.push('AppCode');
    if (!/^\d{14}$/.test(b.BatchCode)) problems.push('BatchCode');
    if (b.ClientSecret !== CLIENT.secret) problems.push('ClientSecret');
    const seen = new Set();
    const bad = [];
    b.PosSales.forEach((s, i) => {
      const dup = s.ReceiptNo + '|' + s.SalesType;
      const [d, m, y] = s.ReceiptDate.split('/').map(Number);
      const ok = s.PropertyCode === b.PropertyCode && s.POSInterfaceCode === b.POSInterfaceCode && !seen.has(dup) && /^\d{2}\/\d{2}\/\d{4}$/.test(s.ReceiptDate) && /^\d{2}:\d{2}:\d{2}$/.test(s.ReceiptTime) &&
        new Date(Date.UTC(y, m - 1, d)) <= new Date() && ['TotalSalesAmtB4Tax', 'TotalSalesAmtAfterTax', 'ServiceChargeAmt', 'PaymentAmt'].every((k) => s[k] >= 0) &&
        s.Items.every((x) => x.ItemAmt >= 0) && ['Sales', 'Void', 'Return', 'Refund', 'Exchange'].includes(s.SalesType) && !(mall.behavior.rejectReceipts || []).includes(s.ReceiptNo);
      seen.add(dup);
      if (!ok) bad.push(i + 1);
    });
    mall.batches.push({ batchCode: b.BatchCode, interface: b.POSInterfaceCode, records: b.PosSales, header: b });
    if (problems.length) return send(200, { BatchCode: b.BatchCode, ReturnStatus: 'Failed', RecordsReceived: b.PosSales.length, RecordsImported: 0, ErrorDetails: 'Bad header: ' + problems.join(','), DefectiveRowNos: '' });
    if (mall.behavior.ambiguous) return send(200, { BatchCode: b.BatchCode, ReturnStatus: 'Partial', RecordsReceived: b.PosSales.length, RecordsImported: 1, ErrorDetails: 'Some rows failed', DefectiveRowNos: '' });
    if (mall.behavior.camelCase && !bad.length) return send(200, { batchCode: b.BatchCode, returnStatus: 'Success', recordReceived: b.PosSales.length, recordImported: b.PosSales.length, recordsReceived: b.PosSales.length, recordsImported: b.PosSales.length, errorDetails: null, defectiveRowNos: 0 });
    return send(200, { BatchCode: b.BatchCode, ReturnStatus: bad.length ? 'Partial' : 'Success', RecordsReceived: b.PosSales.length, RecordsImported: b.PosSales.length - bad.length, ErrorDetails: bad.length ? 'Row errors' : '', DefectiveRowNos: bad.join(',') });
  }
  send(404, {});
});
let base;
test.before(async () => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); base = 'http://127.0.0.1:' + server.address().port; });
test.after(() => server.close());

// ---- in-memory documents and clock
const UID = 'acct-1';
let docs, clock, workspace;
const deps = () => ({
  allowAnyUrl: true, fetch: (u, i) => fetch(u, i), now: () => clock,
  getDoc: async (c, id) => (docs.has(c + '/' + id) ? JSON.parse(JSON.stringify(docs.get(c + '/' + id))) : null),
  putDoc: async (c, id, d) => { docs.set(c + '/' + id, JSON.parse(JSON.stringify(d))); },
  getPayload: async () => JSON.parse(JSON.stringify(workspace))
});
const sale = (n, extra) => Object.assign({ id: 's' + n, receipt: 'ORD-' + String(n).padStart(4, '0'), createdAt: '2026-11-07T05:' + String(10 + n).padStart(2, '0') + ':00.000Z', date: '2026-11-07', payment: 'Cash', total: 118, status: 'completed', locationId: 'loc-a',
  lines: [{ name: 'Tea', price: 100, qty: 1 }, { name: 'VAT (18%)', code: 'TAX', price: 18, qty: 1, isServiceCharge: true }] }, extra);
const config = (extra) => Object.assign({ enabled: true, environment: 'test', testBaseUrl: base, propertyCode: 'OGF1', intervalMinutes: 60, registers: [{ id: 'r1', name: 'Till 1', locationId: '', posInterfaceCode: CLIENT.id, clientId: CLIENT.id }] }, extra);
const setup = async (sales, cfg) => {
  docs = new Map(); mall.batches = []; mall.tokens = 0; mall.behavior = {}; clock = Date.parse('2026-11-07T10:00:00Z');
  workspace = { settings: { businessType: 'ogf', ogfPush: cfg || config() }, sales };
  await push.saveSecret(UID, deps(), 'r1', CLIENT.secret);
};
const run = (trigger) => push.runPush(UID, { deps: deps(), trigger: trigger || 'manual' });
const sentReceipts = () => mall.batches.flatMap((b) => b.records.map((r) => r.ReceiptNo + ':' + r.SalesType));

test('new receipts go in one batch with the spec header, and are not sent twice', async () => {
  await setup([sale(1), sale(2)]);
  const r = await run();
  assert.equal(r.sent, 2);
  assert.equal(mall.batches.length, 1);
  const b = mall.batches[0];
  assert.equal(b.header.AppCode, 'POS-02');
  assert.equal(b.header.PropertyCode, 'OGF1');
  assert.equal(b.header.POSInterfaceCode, CLIENT.id);
  assert.match(b.batchCode, /^\d{14}$/);
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales', 'ORD-0002:Sales']);
  assert.equal((await run()).sent, 0);
  assert.equal(mall.batches.length, 1);
  assert.equal((await push.statusFor(UID, deps())).lastStatus, 'Nothing to send');
});

test('a void and a refund go in a later batch than their receipt, with the same receipt number', async () => {
  await setup([sale(1)]);
  await run();
  clock += 3600000;
  workspace.sales = [sale(1, { status: 'partially_refunded', total: 59, originalTotal: 118, refunds: [{ id: 'rf1', at: '2026-11-07T06:00:00.000Z', amount: 59, lines: [{ lineIndex: 0, qty: 1, unitPrice: 100, name: 'Tea' }] }] }), sale(2, { status: 'voided', total: 0, originalTotal: 118, voidAt: '2026-11-07T06:30:00.000Z' })];
  const r = await run();
  assert.equal(r.batches.length, 2); // the new receipt, then the voids and refunds
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales', 'ORD-0002:Sales', 'ORD-0001:Refund', 'ORD-0002:Void']);
  const codes = mall.batches.map((b) => b.batchCode);
  assert.equal(new Set(codes).size, codes.length); // one batch number, one submission
  assert.equal((await run()).sent, 0); // nothing is sent twice
});

test('the mall\'s rejected rows are tried again next time, the others stay sent; after five rejections the receipt is held until released', async () => {
  await setup([sale(1), sale(2), sale(3)]);
  mall.behavior.rejectReceipts = ['ORD-0002'];
  let r = await run();
  assert.equal(r.sent, 2);
  assert.equal(r.batches[0].status, 'Partly imported');
  assert.equal(r.batches[0].defectiveRows, '2');
  for (let i = 0; i < 3; i++) { clock += 3600000; r = await run(); assert.equal(r.sent, 0); }
  assert.equal((await push.statusFor(UID, deps())).held.length, 0);
  clock += 3600000; await run(); // the fifth rejection
  const st = await push.statusFor(UID, deps());
  assert.equal(st.held.length, 1);
  assert.equal(st.held[0].receipt, 'ORD-0002');
  mall.behavior.rejectReceipts = [];
  clock += 3600000; assert.equal((await run()).sent, 0); // held: not sent again by itself
  await push.retryHeld(UID, deps());
  clock += 3600000;
  assert.equal((await run()).sent, 1);
});

test('an outage or a refused login leaves everything waiting and does not count against the receipts', async () => {
  await setup([sale(1)]);
  mall.behavior.down = true;
  let r = await run();
  assert.equal(r.sent, 0);
  assert.equal(r.batches[0].status, 'Error');
  assert.match(r.batches[0].message, /HTTP 500/);
  for (let i = 0; i < 6; i++) { clock += 3600000; await run(); }
  assert.equal((await push.statusFor(UID, deps())).held.length, 0);
  mall.behavior.down = false;
  clock += 3600000;
  assert.equal((await run()).sent, 1);
  await setup([sale(1)]);
  mall.behavior.clientId = 'someone-else';
  r = await run();
  assert.equal(r.batches[0].status, 'Error');
  assert.match(r.batches[0].message, /refused the login/);
  assert.deepEqual(sentReceipts(), []);
});

test('a partial answer that does not say which rows failed holds the batch instead of risking a receipt counted twice', async () => {
  await setup([sale(1), sale(2)]);
  mall.behavior.ambiguous = true;
  const r = await run();
  assert.equal(r.batches[0].status, 'Needs attention');
  assert.equal((await push.statusFor(UID, deps())).held.length, 2);
  mall.behavior.ambiguous = false;
  clock += 3600000;
  assert.equal((await run()).sent, 0);
});

test('each register has its own interface code and login; a location with no register is reported, not guessed', async () => {
  const cfg = config({ registers: [{ id: 'r1', name: 'Till A', locationId: 'loc-a', posInterfaceCode: 'PS-A', clientId: CLIENT.id }, { id: 'r2', name: 'Till B', locationId: 'loc-b', posInterfaceCode: 'PS-B', clientId: CLIENT.id }] });
  await setup([sale(1), sale(2, { locationId: 'loc-b' }), sale(3, { locationId: 'loc-c', locationName: 'Kiosk' })], cfg);
  await push.saveSecret(UID, deps(), 'r2', CLIENT.secret);
  await run();
  assert.deepEqual(mall.batches.map((b) => [b.interface, b.records.map((x) => x.ReceiptNo)]), [['PS-A', ['ORD-0001']], ['PS-B', ['ORD-0002']]]);
  assert.match((await push.statusFor(UID, deps())).issues[0].message, /No register is set for Kiosk/);
});

test('it only runs for a Restaurant (OGF) business that is switched on and set up, and the schedule respects the interval', async () => {
  await setup([sale(1)], config({ enabled: false }));
  assert.equal((await run()).skipped, 'disabled');
  await setup([sale(1)]);
  workspace.settings.businessType = 'restaurant';
  assert.equal((await run()).skipped, 'not-ogf');
  await setup([sale(1)], config({ propertyCode: '' }));
  const r = await run();
  assert.equal(r.skipped, 'not-set-up');
  assert.match(r.problems[0], /property code/);
  await setup([sale(1)]);
  assert.equal((await run('schedule')).sent, 1);
  workspace.sales = [sale(1), sale(2)];
  clock += 20 * 60000;
  assert.equal((await run('schedule')).skipped, 'not-due');
  assert.equal((await run('manual')).sent, 1); // a person pressing Send now does not wait
  clock += 61 * 60000;
  workspace.sales = [sale(1), sale(2), sale(3)];
  assert.equal((await run('schedule')).sent, 1);
});

test('sales before the start date, and sales dated in the future, are not sent', async () => {
  await setup([sale(1, { date: '2026-11-06', createdAt: '2026-11-06T05:00:00Z' }), sale(2), sale(3, { createdAt: '2026-11-09T05:00:00Z', date: '2026-11-09' })], config({ sendFrom: '2026-11-07' }));
  await run();
  assert.deepEqual(sentReceipts(), ['ORD-0002:Sales']);
});

test('the client secret is stored where the business\'s own browser cannot read it, and is never given back', async () => {
  await setup([sale(1)]);
  const keys = [...docs.keys()];
  assert.ok(keys.every((k) => k.startsWith(push.COLLECTION + '/')));
  const secretKey = keys.find((k) => JSON.stringify(docs.get(k)).includes(CLIENT.secret));
  assert.ok(secretKey);
  const id = secretKey.split('/')[1];
  assert.notEqual(id, UID);
  const data = docs.get(secretKey);
  for (const owner of ['uid', 'userUid', 'ownerUid', 'email']) assert.equal(owner in data, false); // belongs() in appwrite.js decides access by these
  const status = await push.statusFor(UID, deps());
  assert.deepEqual(status.secrets, { r1: true });
  assert.equal(JSON.stringify(status).includes(CLIENT.secret), false);
  const preview = await push.previewFor(UID, deps(), 3);
  assert.equal(JSON.stringify(preview).includes(CLIENT.secret), false);
  assert.equal(preview.PosSales[0].SalesType, 'Sales');
  assert.deepEqual((await push.deleteSecret(UID, deps(), 'r1')).ok, true);
  assert.deepEqual((await push.statusFor(UID, deps())).secrets, {});
  assert.match((await push.saveSecret(UID, deps(), 'r1', '   ')).error, /secret/);
});

test('the test connection says whether the mall accepted the login', async () => {
  await setup([]);
  assert.equal((await push.testConnection(UID, deps(), 'r1')).ok, true);
  mall.behavior.clientId = 'wrong';
  const bad = await push.testConnection(UID, deps(), 'r1');
  assert.equal(bad.ok, false);
  assert.match(bad.message, /refused the login/);
});

test('server addresses must be public https names, and batch numbers are unique within a second', () => {
  assert.ok(push.safeBaseUrl('https://pos-api.example.com/').url);
  assert.equal(push.safeBaseUrl('https://pos-api.example.com/api/').url, 'https://pos-api.example.com/api');
  for (const bad of ['http://pos-api.example.com', 'https://localhost', 'https://10.0.0.5', 'https://[::1]', 'https://printer.local', 'not a url', ''])
    assert.ok(push.safeBaseUrl(bad).error, bad);
  const taken = new Set();
  const a = push.batchCode(Date.parse('2026-11-07T10:00:00Z'), taken);
  const b = push.batchCode(Date.parse('2026-11-07T10:00:00Z'), taken);
  assert.equal(a, '07112026153000'); // 10:00 UTC is 15:30 in Colombo
  assert.notEqual(a, b);
  assert.equal(b, '07112026153001');
});

test('a login the mall refuses is reported as refused, also when it answers HTTP 200 with null token fields (as OGF\'s server does)', async () => {
  await setup([]);
  const realFetch = global.fetch;
  global.fetch = async (url, init) => (String(url).endsWith('/connect/token') ? new Response(JSON.stringify({ token_type: null, access_token: null, expires_in: 0 }), { status: 200, headers: { 'Content-Type': 'application/json' } }) : realFetch(url, init));
  try {
    const r = await push.testConnection(UID, deps(), 'r1');
    assert.equal(r.ok, false);
    assert.match(r.message, /refused the login/);
  } finally { global.fetch = realFetch; }
});

test('sales after the last day of the lease are not sent, and the production address is refused for testing', async () => {
  await setup([sale(1, { date: '2026-11-07' }), sale(2, { date: '2026-11-09', createdAt: '2026-11-09T05:00:00Z' })], config({ sendTo: '2026-11-08' }));
  clock = Date.parse('2026-11-10T00:00:00Z');
  await run();
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales']);
  const cfg = push.cleanConfig({ environment: 'test', testBaseUrl: 'https://mims.imonitor.center', propertyCode: 'CCB1', registers: [{ id: 'r', posInterfaceCode: 'P', clientId: 'c' }] });
  assert.ok(push.configProblems(cfg, { r: 'x' }).some((p) => /production address/.test(p)));
  assert.equal(push.configProblems(push.cleanConfig(Object.assign({}, cfg, { testBaseUrl: 'https://d3dsrywsljg161.cloudfront.net' })), { r: 'x' }).length, 0);
  assert.ok(push.configProblems(push.cleanConfig({ propertyCode: 'C', sendFrom: '2026-08-15', sendTo: '2026-01-01', testBaseUrl: 'https://x.example.com', registers: [{ id: 'r', posInterfaceCode: 'P', clientId: 'c' }] }), { r: 'x' }).some((p) => /before the first day/.test(p)));
});

test('the answer is read in camelCase too, as the real OGF server sends it', async () => {
  await setup([sale(1)]);
  mall.behavior.camelCase = true;
  await run();
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales']);
  const st = await push.statusFor(UID, deps());
  assert.equal(Object.keys(st.failed || {}).length, 0);
});

test('a batch refused for one named record (Invalid ReceiptDate on Item Index 1) fails only that receipt; the others go in the next batch', async () => {
  const a = push.readAnswer({ ok: true, status: 200, json: { returnStatus: 'Failed', recordsReceived: 0, recordsImported: 0, errorDetails: 'Invalid ReceiptDate on Item Index 1.', defectiveRowNos: 0 } }, 3);
  assert.deepEqual(a.sent, []);
  assert.deepEqual(a.failed.map((f) => f.index), [1]);
  const one = push.readAnswer({ ok: true, status: 200, json: { returnStatus: 'Failed', recordsImported: 0, errorDetails: 'Invalid PropertyCode on Item Index 0.' } }, 1);
  assert.deepEqual(one.failed.map((f) => f.index), [0]);
});

test('a sale older than 30 days is not sent (OGF refuses it) and is listed for a manual re-sync', async () => {
  await setup([sale(1, { createdAt: '2026-09-01T05:00:00.000Z', date: '2026-09-01' }), sale(2)]);
  await run();
  assert.deepEqual(sentReceipts(), ['ORD-0002:Sales']);
  const c = push.collect({ sales: [sale(1, { createdAt: '2026-09-01T05:00:00.000Z', date: '2026-09-01' })] }, push.cleanConfig(config()), { sent: {}, held: {}, failed: {} }, Date.parse('2026-11-07T10:00:00Z'));
  assert.match(c.problems[0].message, /Older than 30 days/);
});

test('re-sync a date range: the sales of those days are sent again; the range must lie inside OGF\'s 30 days', async () => {
  await setup([sale(1), sale(2, { createdAt: '2026-11-06T05:00:00.000Z', date: '2026-11-06' })]);
  await run();
  assert.equal(sentReceipts().length, 2);
  mall.batches = [];
  const r = await push.resendRange(UID, deps(), { from: '2026-11-07', to: '2026-11-07' });
  assert.deepEqual(r, { ok: true, released: 1 });
  await run();
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales']); // only the chosen day, not 6 November
  assert.equal((await push.resendRange(UID, deps(), { from: '2026-09-01', to: '2026-09-02' })).ok, false);
  assert.equal((await push.resendRange(UID, deps(), { from: '2026-11-07', to: '2026-11-08' })).ok, false); // tomorrow
  assert.equal((await push.resendRange(UID, deps(), { from: '2026-11-07', to: '2026-11-06' })).ok, false);
});

test('half of the sales: every second sale of the day is sent, the choice is made once and never changes, voids follow only sent sales', async () => {
  const day = (n, extra) => sale(n, Object.assign({ createdAt: '2026-11-07T05:' + String(10 + n).padStart(2, '0') + ':00.000Z' }, extra));
  await setup([day(1), day(2), day(3), day(4)], config({ sendShare: 50 }));
  await run();
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales', 'ORD-0003:Sales']);
  // a sale made later takes the next place (5th = sent); an earlier run's choices do not move
  await setup([day(1), day(2), day(3), day(4)], config({ sendShare: 50 }));
  const fresh = () => ({ share: {}, dayCount: {}, sent: {}, failed: {}, held: {} });
  const state = fresh();
  const payload = { sales: [day(4), day(2), day(1), day(3)] };
  const cfg = push.cleanConfig(config({ sendShare: 50 }));
  const a = push.collect(payload, cfg, state, Date.parse('2026-11-08T00:00:00Z'));
  assert.deepEqual(a.newSales.map((x) => x.record.ReceiptNo), ['ORD-0001', 'ORD-0003']); // whatever order they arrive in
  const b = push.collect({ sales: payload.sales.concat([day(5)]) }, cfg, state, Date.parse('2026-11-08T00:00:00Z'));
  assert.deepEqual(b.newSales.map((x) => x.record.ReceiptNo), ['ORD-0001', 'ORD-0003', 'ORD-0005']);
  // a void of a sale that was not selected is not sent either
  const voided = push.collect({ sales: [day(1), day(2, { status: 'voided', voidAt: '2026-11-07T06:00:00.000Z' })] }, cfg, { share: { 'loc-a|ORD-0001': true }, dayCount: { '2026-11-07': 1 }, sent: { 'loc-a|ORD-0001': { s: 'x' } }, failed: {}, held: {} }, Date.parse('2026-11-08T00:00:00Z'));
  assert.equal(voided.reversals.length, 0);
  // 100 means everything
  assert.equal(push.cleanConfig({ sendShare: 30 }).sendShare, 100);
});

test('when the record of what was sent cannot be read, nothing is sent and the record stays', async () => {
  const stored = new Map(), down = new Set();
  const lib = {
    getDocument: async (c, id) => { if ([...down].some((d) => (c + '/' + id).includes(d))) throw new Error('database away'); return stored.has(c + '/' + id) ? { data: JSON.parse(JSON.stringify(stored.get(c + '/' + id))) } : null; },
    upsertDocument: async (c, id, d) => { stored.set(c + '/' + id, JSON.parse(JSON.stringify(d))); },
    queryDocuments: async () => { throw new Error('database away'); }
  };
  await setup([sale(1)]);
  const live = Object.assign(push.realDeps(lib), { allowAnyUrl: true, now: () => clock }), go = () => push.runPush(UID, { deps: live, trigger: 'manual' });
  stored.set('users/' + UID + '/pos/main', { payload: workspace });
  await push.saveSecret(UID, live, 'r1', CLIENT.secret);
  assert.equal((await go()).sent, 1);
  for (const broken of [push.idOf(UID, 'state'), push.idOf(UID, 'secrets'), 'users/']) { down.add(broken); clock += 7200000; await assert.rejects(go(), /database away/); down.clear(); }
  await assert.rejects(live.listAccounts(), /database away/);
  down.add(push.idOf(UID, 'secrets')); await assert.rejects(push.saveSecret(UID, live, 'r2', 'x')); down.clear(); // would have wiped r1's secret
  assert.equal((await go()).sent, 0);
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales']);
});

test('a run that is stopped between two batches does not send the first one again', async () => {
  await setup(Array.from({ length: 101 }, (_, i) => sale(i + 1, { createdAt: '2026-11-07T05:00:00.000Z' }))); // one more than a batch holds
  const real = deps(); let calls = 0;
  // the function is ended by the host after the first batch: nothing it would still do happens
  const killed = Object.assign(deps(), { fetch: (u, i) => (/importpossales/.test(u) && ++calls > 1 ? new Promise(() => {}) : fetch(u, i)) });
  push.runPush(UID, { deps: killed, trigger: 'manual' });
  for (let n = 0; calls < 2 && n < 200; n++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls, 2);
  clock += 300000; // the lock of the stopped run has passed
  await push.runPush(UID, { deps: real, trigger: 'manual' });
  assert.deepEqual(mall.batches.map((b) => b.records.length), [100, 1]);
  assert.equal(new Set(sentReceipts()).size, 101);
});

test('a record that cannot be saved stops the run, says so, and the next run sends only the rest', async () => {
  await setup([sale(1)]);
  const flaky = deps(), put = flaky.putDoc; let saves = 0;
  flaky.putDoc = async (...a) => { if (++saves === 2) throw new Error('database away'); return put(...a); };
  await assert.rejects(push.runPush(UID, { deps: flaky, trigger: 'manual' }), /database away/);
  assert.equal((await push.statusFor(UID, deps())).lastStatus, 'Error');
  assert.equal((await run()).sent, 0);
  assert.deepEqual(sentReceipts(), ['ORD-0001:Sales']);
});
