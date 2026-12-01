'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { createServer, loadConfig, privateAddress } = require('../print-service/ceylonry-print.js');

const listen = (server) => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));

// a pretend printer on this computer, and a service that is allowed to reach it
async function setup(options = {}) {
  const jobs = [];
  const printer = net.createServer((socket) => {
    const parts = [];
    socket.on('data', (d) => parts.push(d));
    socket.on('end', () => jobs.push(Buffer.concat(parts)));
  });
  const printerPort = await listen(printer);
  const service = createServer({ key: 'secret-key', allowAddress: (ip) => ip === '127.0.0.1', ports: [printerPort], timeoutMs: 1500, ...options });
  const port = await listen(service);
  const call = (route, { method = 'GET', headers = {}, body } = {}) =>
    fetch(`http://127.0.0.1:${port}${route}`, { method, headers: { 'X-Print-Key': 'secret-key', ...headers }, body: body && JSON.stringify(body) });
  const close = () => { service.close(); printer.close(); };
  return { jobs, printer, printerPort, call, close };
}
const job = (port, text, host = '127.0.0.1') => ({ host, port, data: Buffer.from(text).toString('base64') });

test('print service sends the job bytes to the printer', async () => {
  const s = await setup();
  try {
    assert.strictEqual((await (await s.call('/status')).json()).service, 'ceylonry-print');
    const results = await Promise.all(['first ticket', 'second ticket'].map((t) => s.call('/print', { method: 'POST', body: job(s.printerPort, t) })));
    assert.deepStrictEqual(results.map((r) => r.status), [200, 200]);
    assert.deepStrictEqual(s.jobs.map(String).sort(), ['first ticket', 'second ticket']);
  } finally { s.close(); }
});

test('print service refuses a wrong key, other websites, other ports and addresses outside the shop', async () => {
  const s = await setup();
  try {
    const post = (body, headers) => s.call('/print', { method: 'POST', body, headers });
    assert.strictEqual((await post(job(s.printerPort, 'x'), { 'X-Print-Key': 'wrong' })).status, 401);
    assert.strictEqual((await s.call('/status', { headers: { 'X-Print-Key': '' } })).status, 401);
    const evil = await post(job(s.printerPort, 'x'), { Origin: 'https://ceylonrylabs.io.evil.com' });
    assert.strictEqual(evil.status, 403);
    assert.strictEqual(evil.headers.get('access-control-allow-origin'), null);
    assert.strictEqual((await post(job(22, 'x'))).status, 400);
    assert.strictEqual((await post({ host: '127.0.0.1', port: s.printerPort, data: '' })).status, 400);
    assert.strictEqual((await post(job(s.printerPort, 'x', 'bad host/'))).status, 400);
    assert.strictEqual(s.jobs.length, 0);
  } finally { s.close(); }
  const strict = await setup({ allowAddress: undefined }); // the real rule: only shop network addresses
  try {
    for (const host of ['127.0.0.1', '8.8.8.8']) assert.strictEqual((await strict.call('/print', { method: 'POST', body: job(strict.printerPort, 'x', host) })).status, 403);
  } finally { strict.close(); }
});

test('print service answers the browser check for the Ceylonry sites', async () => {
  const s = await setup();
  try {
    for (const origin of ['https://ceylonrylabs.io', 'https://pos.ceylonrylabs.io']) {
      const r = await s.call('/print', { method: 'OPTIONS', headers: { Origin: origin, 'X-Print-Key': '' } });
      assert.strictEqual(r.status, 204);
      assert.strictEqual(r.headers.get('access-control-allow-origin'), origin);
      assert.strictEqual(r.headers.get('access-control-allow-private-network'), 'true');
    }
    assert.strictEqual((await s.call('/status', { headers: { Origin: 'http://pos.ceylonrylabs.io' } })).status, 403);
  } finally { s.close(); }
});

test('print service says when a printer cannot be reached', async () => {
  const s = await setup();
  try {
    s.printer.close();
    const r = await s.call('/print', { method: 'POST', body: job(s.printerPort, 'x') });
    assert.strictEqual(r.status, 502);
    assert.match((await r.json()).error, /could not be reached/);
  } finally { s.close(); }
});

test('print service keeps its key and remembers network access', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cp-')), 'config.json');
  const first = loadConfig(file);
  assert.ok(first.key.length >= 16);
  assert.strictEqual(first.lan, false);
  assert.strictEqual(loadConfig(file, ['--lan']).lan, true);
  const again = loadConfig(file);
  assert.deepStrictEqual([again.key, again.lan, again.port], [first.key, true, 9321]);
  assert.strictEqual(loadConfig(file, ['--local']).lan, false);
  for (const ip of ['10.0.0.1', '172.16.0.1', '192.168.1.5', '169.254.1.1']) assert.ok(privateAddress(ip));
  for (const ip of ['127.0.0.1', '172.32.0.1', '8.8.8.8', '0.0.0.0', 'x']) assert.ok(!privateAddress(ip));
});
