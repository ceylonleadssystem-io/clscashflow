// The maintenance switch (SITE_CLOSED=on): nothing that changes data may leave for the database or the card company; reading still works.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

test('a closed site refuses every change and still reads', async function(t) {
  const seen = [];
  const server = http.createServer(function(req, res) { seen.push(req.method); req.resume(); res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ $id: 'x', docId: 'x', data: '{}', total: 0, documents: [], users: [] })); });
  await new Promise(function(done) { server.listen(0, '127.0.0.1', done); });
  const before = Object.assign({}, process.env);
  t.after(function() { server.close(); server.closeAllConnections(); ['APPWRITE_ENDPOINT', 'APPWRITE_API_KEY', 'ONEPAY_APP_TOKEN', 'SITE_CLOSED'].forEach(function(k) { if (before[k] === undefined) delete process.env[k]; else process.env[k] = before[k]; }); });
  Object.assign(process.env, { APPWRITE_ENDPOINT: 'http://127.0.0.1:' + server.address().port + '/v1', APPWRITE_API_KEY: 'test', ONEPAY_APP_TOKEN: 'test', SITE_CLOSED: 'on' });
  delete require.cache[require.resolve('../netlify/lib/appwrite')];
  const lib = require('../netlify/lib/appwrite');
  const onepay = require('../netlify/lib/onepay');
  const { Storage } = require('node-appwrite');
  const { InputFile } = require('node-appwrite/file');
  const health = require('../netlify/functions/health').handler;
  const isClosed = async function() { return JSON.parse((await health({ httpMethod: 'GET' })).body).closed; };
  const picture = function(size) { return new Storage(lib.serverClient()).createFile({ bucketId: 'b', fileId: 'f', file: InputFile.fromBuffer(Buffer.alloc(size), 'a.png') }); };
  let charges = 0;
  const bank = async function() { charges += 1; return { ok: true, json: async function() { return {}; } }; };

  const changes = {
    save: function() { return lib.upsertDocument('users', 'u1', { name: 'A' }, true); },
    remove: function() { return lib.deleteDocument('users', 'u1'); },
    'new account': function() { return lib.users().create({ userId: 'u', email: 'a@example.com', password: 'example-pass', name: 'A' }); },
    'remove account': function() { return lib.users().delete('u'); },
    picture: function() { return picture(10); },
    'big picture (sent in parts)': function() { return picture(6 * 1024 * 1024); },
    charge: function() { return onepay.api('POST', '/payments', {}, 'k', bank); },
    'cancel a subscription': function() { return onepay.api('DELETE', '/subscriptions/s', undefined, undefined, bank); }
  };
  for (const [name, change] of Object.entries(changes)) await assert.rejects(change, function(e) { return e.statusCode === 503 && e.closed === true && /moving to a new server/.test(e.message); }, name);
  assert.deepEqual(seen.filter(function(m) { return m !== 'GET'; }), []);
  assert.equal(charges, 0);
  assert.equal(await isClosed(), true);
  await lib.users().list();
  await onepay.api('GET', '/prices', undefined, undefined, bank);
  assert.equal(charges, 1);

  delete process.env.SITE_CLOSED;
  assert.equal(await isClosed(), false);
  await lib.upsertDocument('users', 'u1', { name: 'A' }, true);
  await onepay.api('POST', '/payments', {}, 'k', bank);
  assert.ok(seen.some(function(m) { return m !== 'GET'; }));
  assert.equal(charges, 2);
});

// A second connection made elsewhere would go around the switch.
test('only lib/appwrite.js connects to the database with the key', function() {
  const root = path.join(__dirname, '../netlify');
  const files = ['lib', 'functions'].flatMap(function(dir) { return fs.readdirSync(path.join(root, dir)).filter(function(f) { return f.endsWith('.js'); }).map(function(f) { return dir + '/' + f; }); });
  assert.deepEqual(files.filter(function(f) { return /\.setKey\(/.test(fs.readFileSync(path.join(root, f), 'utf8')); }), ['lib/appwrite.js']);
});
