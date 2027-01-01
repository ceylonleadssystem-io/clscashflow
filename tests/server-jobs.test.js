'use strict';
// scripts/server/run-job.cjs: the scheduled jobs on our own server. The last part needs TEST_DATABASE_URL: an EMPTY database whose name ends in _test (it is wiped).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { JOBS, runJob } = require('../scripts/server/run-job.cjs');

const url = process.env.TEST_DATABASE_URL, nowhere = 'postgres://nobody@127.0.0.1:1/none';
const quietly = async (work) => { const { log, error } = console, said = []; console.log = console.error = (...a) => said.push(a.join(' ')); try { return [await work(), said.join('\n')]; } finally { Object.assign(console, { log, error }); } };

test('a job does nothing unless it is switched on, and never without our own database', async () => {
  for (const SCHEDULED_JOBS of [undefined, '', 'off', 'true']) { const [code, said] = await quietly(() => runJob('billing-scheduled', { SCHEDULED_JOBS, DATABASE_URL: nowhere })); assert.equal(code, 0); assert.match(said, /switched off/); }
  const [code, said] = await quietly(() => runJob('billing-scheduled', { SCHEDULED_JOBS: 'on', APPWRITE_API_KEY: 'x' }));
  assert.equal(code, 1); assert.match(said, /DATABASE_URL is not set/);
  for (const name of ['readable-copy-scheduled', '../lib/appwrite', undefined]) assert.equal((await quietly(() => runJob(name, { SCHEDULED_JOBS: 'on', DATABASE_URL: nowhere })))[0], 1);
});

test('the server has a timer for every job, at the times Netlify uses', () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8'), setup = read('scripts/server/setup.sh'), netlify = read('netlify.toml');
  const times = { '0 2 * * *': '*-*-* 02:00:00 UTC', '*/15 * * * *': '*:0/15' };
  for (const job of JOBS) {
    const cron = netlify.match(new RegExp('functions\\."' + job + '"\\]\\s+schedule = "([^"]+)"'))[1];
    assert.ok(setup.includes('job_timer ' + job + " '" + times[cron] + "'"), job);
    assert.ok(setup.includes('ceylonry-job-' + job + '.timer'), job);
  }
});

test('with a real PostgreSQL', { skip: !url && 'TEST_DATABASE_URL is not set' }, async (t) => {
  const { Pool } = require('pg');
  const wipe = new Pool({ connectionString: url, max: 1, idleTimeoutMillis: 0 }); // stays open: the lock keeps the other database tests waiting
  assert.match((await wipe.query('select current_database() as name')).rows[0].name, /_test$/);
  await wipe.query('select pg_advisory_lock(1)');
  await wipe.query('drop schema if exists pos, accounts, admin cascade; drop table if exists documents, images');
  const lib = require('../netlify/lib/appwrite'), { start } = require('../scripts/server/pg-store.cjs'), push = require('../netlify/lib/ogf-push');
  const env = { SCHEDULED_JOBS: 'on', DATABASE_URL: url }, real = push.realDeps;
  let received = 0;
  const mall = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    if (req.url === '/connect/token') return res.end(JSON.stringify({ access_token: 't' }));
    const b = JSON.parse(body), n = b.PosSales.length; received += n;
    res.end(JSON.stringify({ BatchCode: b.BatchCode, ReturnStatus: 'Success', RecordsReceived: n, RecordsImported: n, ErrorDetails: '', DefectiveRowNos: '' }));
  });
  await new Promise((r) => mall.listen(0, '127.0.0.1', r));
  push.realDeps = (l) => Object.assign(real(l), { allowAnyUrl: true }); // the stand-in mall is http on this computer
  t.after(async () => { push.realDeps = real; lib.useStore(null); mall.close(); await wipe.end(); });
  // each look at the data has its own connection: a job closes its own when it is done
  const withData = async (work) => { const { pool } = await start(lib, url); try { return await work(pool); } finally { await pool.end(); } };
  const invoices = () => withData(() => lib.queryDocuments('users/shop1/posInvoices', {}));

  await t.test('billing: the account that is due gets one invoice, however often the job runs', async () => {
    const soon = new Date(Date.now() + 3 * 86400000).toISOString(), due = { product: 'pos', posInvoiceBilling: true, posTrialEnd: soon };
    await withData(async () => {
      await lib.upsertDocument('users', 'shop1', due, false);
      await lib.upsertDocument('users', 'shop2', { ...due, posInvoiceBilling: false }, false);
      await lib.upsertDocument('users', 'shop3', { ...due, posTrialEnd: new Date(Date.now() + 20 * 86400000).toISOString() }, false);
      await lib.upsertDocument('users/shop1/pos', 'main', { ownerUid: 'shop1', payload: { settings: { plan: { tier: 'starter' } }, sales: [] } }, false);
    });
    let [code, said] = await quietly(() => runJob('billing-scheduled', env));
    assert.equal(code, 0, said); assert.match(said, /"created":1,"charged":0,"failed":0/);
    [code, said] = await quietly(() => runJob('billing-scheduled', env));
    assert.equal(code, 0); assert.match(said, /"created":0/);
    const made = await invoices();
    assert.equal(made.length, 1); assert.equal(made[0].data.status, 'unpaid');
    assert.equal(await withData(async () => (await lib.getDocument('users', 'shop1')).data.posBillingInvoice), made[0].data.number);
    assert.equal(await withData(async () => (await lib.queryDocuments('users/shop2/posInvoices', {})).length + (await lib.queryDocuments('users/shop3/posInvoices', {})).length), 0);
  });
  await t.test('sales push: a sale is sent once', async () => {
    const at = new Date(Date.now() - 2 * 86400000).toISOString();
    await withData(async () => {
      const deps = push.realDeps(lib);
      await lib.upsertDocument('users/mall1/pos', 'main', { ownerUid: 'mall1', payload: {
        settings: { businessType: 'ogf', ogfPush: { enabled: true, environment: 'test', testBaseUrl: 'http://127.0.0.1:' + mall.address().port, propertyCode: 'OGF1', registers: [{ id: 'r1', name: 'Till', posInterfaceCode: 'CCB1-PS-23-00000039', clientId: 'c' }], sendFrom: at.slice(0, 10) } },
        sales: [{ id: 's1', receipt: 'ORD-1', createdAt: at, date: at.slice(0, 10), payment: 'Cash', total: 100, locationId: 'l', lines: [{ name: 'Tea', price: 100, qty: 1 }] }] } }, false);
      await push.saveSecret('mall1', deps, 'r1', 'made-up-secret');
    });
    let [code, said] = await quietly(() => runJob('ogf-push-scheduled', env));
    assert.equal(code, 0, said); assert.match(said, /"businesses":1,"ran":1,"sent":1/); assert.equal(received, 1);
    [, said] = await quietly(() => runJob('ogf-push-scheduled', env));
    assert.match(said, /"ran":0,"sent":0/);
    // the interval has passed: it runs again, and the sale is not sent again
    await withData(async () => { const id = push.idOf('mall1', 'state'), doc = await lib.getDocument(push.COLLECTION, id); assert.ok(doc); await lib.upsertDocument(push.COLLECTION, id, { ...doc.data, lastRunAt: '2026-01-01T00:00:00.000Z' }, false); });
    [, said] = await quietly(() => runJob('ogf-push-scheduled', env));
    assert.match(said, /"ran":1,"sent":0/); assert.equal(received, 1);
  });
});
