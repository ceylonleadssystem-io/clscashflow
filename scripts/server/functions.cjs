'use strict';
// Runs the files in netlify/functions on our own server, unchanged, at the same addresses (/.netlify/functions/<name>). Caddy sits in front of it
// (scripts/server/Caddyfile); it listens on this machine only. Settings and keys come from /etc/ceylonry/functions.env, never from the repository.
//   node functions.cjs           starts the server
//   node functions.cjs --check   loads every function and stops (deploy.sh does this before it switches to a new version)
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { isUtf8 } = require('node:buffer');

const PREFIX = '/.netlify/functions/';
const MAX_BODY = 20 * 1024 * 1024;
const DEFAULT_HEADERS = { 'cache-control': 'no-store', 'x-frame-options': 'DENY', 'x-content-type-options': 'nosniff' }; // as in netlify.toml

function loadFunctions(dir) {
  const handlers = new Map(), failed = [];
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js'))) {
    const name = file.slice(0, -3);
    // Scheduled jobs are loaded, so a broken one stops an update, but are not reachable from the web, as on Netlify. run-job.cjs runs them.
    try { const { handler } = require(path.join(dir, file)); if (!name.endsWith('-scheduled')) handlers.set(name, handler); } catch (error) { failed.push(name); console.error('function could not be loaded: ' + name, error); }
  }
  // a folder is a function too when it holds a file of the same name
  for (const entry of fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory())) {
    const file = [entry.name + '.js', 'index.js'].map((f) => path.join(dir, entry.name, f)).find((f) => fs.existsSync(f));
    if (!file) continue;
    try { handlers.set(entry.name, require(file).handler); } catch (error) { failed.push(entry.name); console.error('function could not be loaded: ' + entry.name, error); }
  }
  return { handlers, failed };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const parts = []; let size = 0;
    req.on('data', (part) => { size += part.length; if (size <= MAX_BODY) parts.push(part); }); // the rest is read and dropped, so the 413 reaches the sender
    req.on('end', () => (size > MAX_BODY ? reject(Object.assign(new Error('too large'), { statusCode: 413 })) : resolve(Buffer.concat(parts))));
    req.on('error', reject);
  });
}

// The request in the shape Netlify gives its functions.
function toEvent(req, url, raw) {
  const headers = {};
  for (const [key, value] of Object.entries(req.headers)) headers[key] = Array.isArray(value) ? value.join(', ') : value;
  // Caddy puts the visitor's real address last in x-forwarded-for. These two are only ever set here: a visitor must not choose the address the limits count.
  delete headers['client-ip'];
  headers['x-nf-client-connection-ip'] = String(headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',').pop().trim();
  const query = {}, multi = {};
  for (const [key, value] of url.searchParams) { (multi[key] = multi[key] || []).push(value); query[key] = multi[key].join(', '); }
  const text = isUtf8(raw);
  return {
    httpMethod: req.method, path: url.pathname, rawUrl: (headers['x-forwarded-proto'] || 'http') + '://' + (headers.host || 'localhost') + req.url, rawQuery: url.search.slice(1),
    headers, multiValueHeaders: Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, [v]])),
    queryStringParameters: query, multiValueQueryStringParameters: multi, body: raw.toString(text ? 'utf8' : 'base64'), isBase64Encoded: !text
  };
}

function createServer(handlers) {
  return http.createServer(async (req, res) => {
    const send = (status, headers, body) => {
      for (const [key, value] of Object.entries({ ...DEFAULT_HEADERS, ...headers })) res.setHeader(key, value);
      res.writeHead(status); res.end(req.method === 'HEAD' ? undefined : body);
    };
    const fail = (status, error) => send(status, { 'content-type': 'application/json' }, JSON.stringify({ ok: false, error }));
    let name = '';
    try {
      const url = new URL(req.url, 'http://localhost');
      name = url.pathname.startsWith(PREFIX) ? url.pathname.slice(PREFIX.length).split('/')[0] : '';
      const handler = handlers.get(name);
      if (typeof handler !== 'function') return fail(404, 'Not found.');
      const out = (await handler(toEvent(req, url, await readBody(req)), {})) || {};
      const headers = {};
      for (const [key, value] of Object.entries({ ...out.headers, ...out.multiValueHeaders })) if (value != null) headers[key.toLowerCase()] = Array.isArray(value) ? value.map(String) : String(value);
      send(out.statusCode || 200, headers, out.isBase64Encoded ? Buffer.from(out.body || '', 'base64') : out.body == null ? '' : String(out.body));
    } catch (error) {
      if (error.statusCode === 413) return fail(413, 'The request is too large.');
      console.error('function failed: ' + name, error);
      if (!res.headersSent) fail(500, 'Something went wrong. Please try again.'); else res.destroy();
    }
  });
}

module.exports = { loadFunctions, createServer, MAX_BODY };

if (require.main === module) {
  const { handlers, failed } = loadFunctions(path.join(__dirname, '../../netlify/functions'));
  if (process.argv.includes('--check')) { console.log(handlers.size + ' functions load' + (failed.length ? ', failed: ' + failed.join(', ') : '')); process.exit(failed.length ? 1 : 0); }
  process.on('unhandledRejection', (error) => console.error('unhandled rejection', error)); // one function's slip must not stop the others
  const server = createServer(handlers), port = Number(process.env.PORT) || 8787;
  const listen = () => server.listen(port, '127.0.0.1', () => console.log(handlers.size + ' functions on port ' + port));
  // with a DATABASE_URL the documents and accounts are kept in PostgreSQL, without it in Appwrite. No database: stop, systemd tries again.
  if (process.env.DATABASE_URL) require('./pg-store.cjs').start(require('../../netlify/lib/appwrite'), process.env.DATABASE_URL).then(({ store }) => { handlers.set('account', store.accounts.handler); listen(); }, (error) => { console.error('the database could not be opened', error); process.exit(1); });
  else listen();
  const stop = () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 30000).unref(); };
  process.on('SIGTERM', stop);
  // deploy.sh switches this link to the new version; finish what is running and stop, systemd starts the new one. So deploys need no admin rights.
  const link = process.env.CURRENT_LINK;
  if (link) { const mine = fs.realpathSync(link); const timer = setInterval(() => { let now = mine; try { now = fs.realpathSync(link); } catch (_) { /* being switched */ } if (now !== mine) { clearInterval(timer); stop(); } }, 3000); }
}
