'use strict';
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const { createHelper, allowedOrigin, shopAddress } = require('../helper/server');

const POS = 'https://ceylonrylabs.io';

/** A fake printer on a free port that collects what it is sent. */
function fakePrinter() {
  const got = [];
  const server = net.createServer((s) => s.on('data', (d) => got.push(d)));
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, got, port: server.address().port })));
}
async function start(printerPort, options = {}) {
  const probe = net.createServer();
  await new Promise((r) => probe.listen(0, '127.0.0.1', r));
  const port = probe.address().port;
  await new Promise((r) => probe.close(r));
  const jobs = [];
  const real = createHelper({ port, printerPort, onJob: (j) => jobs.push(j), ...options });
  await new Promise((r) => real.listen(port, '127.0.0.1', r));
  return { real, port, jobs };
}
const call = (port, path, { method = 'GET', origin = POS, body } = {}) =>
  fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { ...(origin ? { Origin: origin } : {}), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) });

test('origins: the POS site and localhost may print, other sites may not', () => {
  assert.ok(allowedOrigin('https://ceylonrylabs.io'));
  assert.ok(allowedOrigin('https://pos.ceylonrylabs.io'));
  assert.ok(allowedOrigin('http://eodtest.localhost:5199'));
  assert.ok(allowedOrigin('http://localhost:5173'));
  assert.ok(!allowedOrigin('https://ceylonrylabs.io.evil.com'));
  assert.ok(!allowedOrigin('http://ceylonrylabs.io'));
  assert.ok(!allowedOrigin('https://evil.com'));
  assert.ok(!allowedOrigin(undefined));
  assert.ok(allowedOrigin('https://preview--x.netlify.app', ['https://preview--x.netlify.app']));
});

test('addresses: only the shop network', () => {
  for (const ok of ['192.168.1.17', '10.0.0.7', '172.16.0.2', 'printer.local']) assert.ok(shopAddress(ok), ok);
  for (const bad of ['8.8.8.8', '127.0.0.1', 'example.com', '172.32.0.1', '']) assert.ok(!shopAddress(bad), bad);
});

test('status and preflight answer the POS site with the private network header', async () => {
  const { real, port } = await start(1);
  try {
    const s = await call(port, '/status');
    assert.equal(s.status, 200);
    assert.equal((await s.json()).ok, true);
    assert.equal(s.headers.get('access-control-allow-origin'), POS);
    const pre = await call(port, '/print', { method: 'OPTIONS' });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-private-network'), 'true');
    assert.equal((await call(port, '/status', { origin: 'https://evil.com' })).status, 403);
    assert.equal((await call(port, '/status', { origin: null })).status, 403);
  } finally {
    real.close();
  }
});

test('print writes the exact bytes to the printer, and refuses bad requests', async () => {
  const printer = await fakePrinter();
  const { real, port, jobs } = await start(printer.port);
  const local = await start(printer.port, { isPrinterAddress: () => true });
  try {
    const bytes = Buffer.from([27, 64, 0, 255, 10, 29, 118, 48, 0, 1, 0, 1, 0, 255]);
    const refused = await call(port, '/print', { method: 'POST', body: { host: '127.0.0.1', bytes: bytes.toString('base64') } });
    assert.equal(refused.status, 400, 'a loopback address is not a printer on the shop network');
    assert.equal((await call(port, '/print', { method: 'POST', body: { host: '192.168.1.17', bytes: '' } })).status, 400);
    assert.equal((await call(port, '/print', { method: 'POST', origin: 'https://evil.com', body: { host: '192.168.1.17', bytes: 'AA==' } })).status, 403);
    assert.equal(printer.got.length, 0);
    assert.equal(jobs.length, 0);
    const sent = await call(local.port, '/print', { method: 'POST', body: { host: '127.0.0.1', bytes: bytes.toString('base64') } });
    assert.equal(sent.status, 200);
    assert.deepEqual(Buffer.concat(printer.got), bytes, 'the printer receives exactly the bytes, pictures included');
    assert.equal(local.jobs[0].ok, true);
    const down = await start(1, { isPrinterAddress: () => true });
    const failed = await call(down.port, '/print', { method: 'POST', body: { host: '127.0.0.1', bytes: 'AA==' } });
    assert.equal(failed.status, 502);
    assert.match((await failed.json()).error, /could not be reached \(ECONNREFUSED\)/);
    down.real.close();
  } finally {
    local.real.close();
    real.close();
    printer.server.close();
  }
});

test('the POS download links name the files and release the build workflow publishes', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.join(__dirname, '..', '..', '..');
  const client = fs.readFileSync(path.join(root, 'pos-react/src/printers/xprinter/helperClient.js'), 'utf8');
  const workflow = fs.readFileSync(path.join(root, '.github/workflows/build-helper.yml'), 'utf8');
  const build = JSON.parse(fs.readFileSync(path.join(root, 'printers/xprinter/helper/package.json'), 'utf8')).build;
  assert.match(client, /ceylonrylabs\.io\/downloads\/print-helper\//);
  assert.match(workflow, /gh release create helper-latest/);
  const names = [...client.matchAll(/RELEASE \+ "([^"]+)"/g)].map((m) => m[1]);
  assert.equal(names.length, 3);
  const expected = [build.nsis.artifactName.replace('${arch}', 'x64').replace('${ext}', 'exe')]
    .concat(['arm64', 'x64'].map((a) => build.mac.artifactName.replace('${arch}', a).replace('${ext}', 'dmg')));
  assert.deepEqual(names, expected);
  const fetchScript = fs.readFileSync(path.join(root, 'printers/xprinter/scripts/fetch-helper-installers.mjs'), 'utf8');
  for (const n of expected) assert.ok(fetchScript.includes(n), n + ' is fetched at deploy');
  assert.match(fs.readFileSync(path.join(root, 'package.json'), 'utf8'), /fetch-helper-installers/);
  assert.match(fs.readFileSync(path.join(root, '.gitignore'), 'utf8'), /^downloads\/$/m);
});

test('when the Mac blocks the shop network the job goes through the system print queue; other failures are not retried', async () => {
  const blocked = Object.assign(new Error('The printer at 10.0.0.5 could not be reached (EHOSTUNREACH).'), {});
  const refused = new Error('The printer at 10.0.0.5 could not be reached (ECONNREFUSED).');
  const via = [];
  const bytes = Buffer.from([27, 64, 1, 2, 3]);
  const post = (port) => call(port, '/print', { method: 'POST', body: { host: '10.0.0.5', bytes: bytes.toString('base64') } });

  const a = await start(1, { send: async () => { throw blocked; }, fallback: async (host, b) => { via.push([host, b]); } });
  assert.equal((await post(a.port)).status, 200);
  assert.deepEqual(via, [['10.0.0.5', bytes]]);
  assert.equal(a.jobs[0].ok, true);
  a.real.close();

  via.length = 0;
  const b = await start(1, { send: async () => { throw refused; }, fallback: async (host, x) => { via.push(host); } });
  const res = await post(b.port);
  assert.equal(res.status, 502);
  assert.deepEqual(via, [], 'a printer that is off or refusing is not retried through the system');
  b.real.close();

  const c = await start(1, { send: async () => { throw blocked; }, fallback: async () => { throw new Error('no queue'); } });
  const both = await post(c.port);
  assert.equal(both.status, 502);
  assert.match((await both.json()).error, /EHOSTUNREACH.*Mac print system could not print either: no queue/);
  c.real.close();
});

test('the deploy step gets the installers from a private repository with REPO_READ_TOKEN, and from the public links without it', async () => {
  const { main, RELEASE, FILES } = await import('../scripts/fetch-helper-installers.mjs');
  const fs = require('node:fs'), path = require('node:path');
  const dir = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'helper-'));
  const real = globalThis.fetch, before = process.env.REPO_READ_TOKEN;
  let seen = [], refuse = false;
  globalThis.fetch = async (url, init) => {
    seen.push([url, init.headers.Authorization]);
    if (refuse) return new Response('', { status: 401 });
    if (url.endsWith('/tags/helper-latest')) return Response.json({ assets: FILES.map((name, i) => ({ name, url: 'https://api.github.com/assets/' + i })) });
    return new Response('installer');
  };
  try {
    delete process.env.REPO_READ_TOKEN;
    assert.equal(await main(dir), 3);
    assert.deepEqual(seen, FILES.map((f) => [RELEASE + f, undefined]));
    seen = [];
    process.env.REPO_READ_TOKEN = 'test-token';
    assert.equal(await main(dir), 3);
    assert.deepEqual(seen.slice(1), FILES.map((f, i) => ['https://api.github.com/assets/' + i, 'Bearer test-token']));
    refuse = true;
    assert.equal(await main(dir), 0, 'a refused token does not stop the deploy');
    assert.equal(fs.readdirSync(dir).length, 3, 'and keeps the installers that are there');
  } finally {
    globalThis.fetch = real;
    if (before === undefined) delete process.env.REPO_READ_TOKEN; else process.env.REPO_READ_TOKEN = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
