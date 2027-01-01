'use strict';
// scripts/server/functions.cjs must give the functions what Netlify gives them.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { loadFunctions, createServer, MAX_BODY } = require('../scripts/server/functions.cjs');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fn-'));
const write = (name, code) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), code); };
write('echo.js', "exports.handler = async (event) => ({ statusCode: 201, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'max-age=5' }, body: JSON.stringify(event) });");
write('boom.js', "exports.handler = async () => { throw new Error('secret detail'); };");
write('cookies.js', "exports.handler = async () => ({ statusCode: 200, multiValueHeaders: { 'Set-Cookie': ['a=1', 'b=2'] }, isBase64Encoded: true, body: Buffer.from([0, 255, 7]).toString('base64') });");
write('job-scheduled.js', 'exports.handler = async () => ({ statusCode: 200 });');
write('bad-scheduled.js', 'throw new Error("no");');
write('broken.js', 'throw new Error("no");');
write('board/board.js', "exports.handler = async () => ({ statusCode: 200, body: 'board' });");

const quiet = console.error;
let server, base, loaded;
test.before(async () => {
  console.error = () => {};
  loaded = loadFunctions(dir);
  server = createServer(loaded.handlers);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port + '/.netlify/functions/';
});
test.after(() => { console.error = quiet; server.close(); server.closeAllConnections(); fs.rmSync(dir, { recursive: true }); });

test('a function gets method, query, headers and text body, and its status and headers come back', async () => {
  const body = JSON.stringify({ name: 'අඹ 🍵' });
  const res = await fetch(base + 'echo?a=1&b=x%20y&a=2', { method: 'POST', headers: { 'X-Test': 'yes' }, body });
  const event = await res.json();
  assert.equal(res.status, 201);
  assert.equal(res.headers.get('cache-control'), 'max-age=5'); // the function's own header wins
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.deepEqual([event.httpMethod, event.headers['x-test'], event.body, event.isBase64Encoded], ['POST', 'yes', body, false]);
  assert.deepEqual(event.queryStringParameters, { a: '1, 2', b: 'x y' });
});
test('the visitor cannot choose the address that the limits count', async () => {
  const headers = { 'x-nf-client-connection-ip': '1.1.1.1', 'client-ip': '2.2.2.2', 'x-forwarded-for': '3.3.3.3, 9.9.9.9' }; // Caddy's own entry is the last
  const event = await (await fetch(base + 'echo', { headers })).json();
  assert.equal(event.headers['x-nf-client-connection-ip'], '9.9.9.9');
  assert.equal(event.headers['client-ip'], undefined);
});
test('binary goes in and out as base64, and several cookies stay separate', async () => {
  const event = await (await fetch(base + 'echo', { method: 'POST', body: Buffer.from([0, 255, 7]) })).json();
  assert.deepEqual([event.isBase64Encoded, event.body], [true, 'AP8H']);
  const res = await fetch(base + 'cookies');
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [0, 255, 7]);
  assert.deepEqual(res.headers.getSetCookie(), ['a=1', 'b=2']);
});
test('scheduled jobs, unknown names and paths outside the folder are not reachable', async () => {
  for (const name of ['job-scheduled', 'nope', '..%2f..%2fpackage.json', '', 'constructor']) assert.equal((await fetch(base + name)).status, 404, name);
});
test('a failing function answers 500 without details, and a broken file does not stop the others', async () => {
  const res = await fetch(base + 'boom');
  assert.equal(res.status, 500);
  assert.ok(!(await res.text()).includes('secret detail'));
  assert.deepEqual(loaded.failed, ['bad-scheduled', 'broken']);
  assert.equal(await (await fetch(base + 'board')).text(), 'board');
});
test('a body above the limit is refused', async () => {
  assert.equal((await fetch(base + 'echo', { method: 'POST', body: Buffer.alloc(MAX_BODY + 1, 97) })).status, 413);
});
test('every real function loads, except the scheduled ones', () => {
  const real = path.join(__dirname, '../netlify/functions');
  const { handlers, failed } = loadFunctions(real);
  assert.deepEqual(failed, []);
  assert.equal(handlers.size, fs.readdirSync(real).filter((f) => !f.endsWith('-scheduled.js')).length);
  for (const [name, handler] of handlers) assert.equal(typeof handler, 'function', name);
});
