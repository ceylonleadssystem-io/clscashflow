// A small stand-in for the Appwrite databases API (over HTTP, so the real SDK talks to it). Strict where the live one is: unknown columns,
// wrong types, texts that are too long, more than 1,000 rows or 100 query values are refused.
const http = require('node:http');

function fakeAppwrite() {
  const dbs = new Map(), calls = { upserts: 0, rowsWritten: 0, reads: 0 };
  const state = { dbs, calls, fail: null, drop: null };
  const refuse = (code, message) => { throw Object.assign(new Error(message), { code }); };
  const check = (col, row) => {
    for (const [k, v] of Object.entries(row)) {
      if (k.startsWith('$')) continue;
      const a = col.attributes.get(k);
      if (!a) refuse(400, 'Unknown attribute: ' + k);
      if (v === null) continue;
      if (a.type === 'double' ? typeof v !== 'number' : typeof v !== 'string') refuse(400, 'Attribute "' + k + '" has invalid type');
      if (a.type === 'string' && Array.from(v).length > a.size) refuse(400, 'Attribute "' + k + '" is too long');
    }
  };
  const select = (col, queries) => {
    let rows = [...col.documents.values()], limit = 25;
    for (const q of queries.map((x) => JSON.parse(x))) {
      if (q.method === 'equal') { if (q.values.length > 100) refuse(400, 'too many values'); rows = rows.filter((r) => q.values.includes(r[q.attribute])); }
      else if (q.method === 'limit') limit = q.values[0];
      else if (q.method === 'cursorAfter') rows = rows.slice(rows.findIndex((r) => r.$id === q.values[0]) + 1);
      else if (q.method !== 'select') refuse(400, 'unsupported query ' + q.method);
    }
    return rows.slice(0, limit);
  };
  const route = (method, url, body) => {
    const p = url.pathname.replace(/^\/v1\/databases\/?/, '').split('/').filter(Boolean);
    if (!p.length) { if (dbs.has(body.databaseId)) refuse(409, 'exists'); dbs.set(body.databaseId, new Map()); return {}; }
    const db = dbs.get(p[0]) || refuse(404, 'Database not found');
    if (p.length === 2) { if (db.has(body.collectionId)) refuse(409, 'exists'); db.set(body.collectionId, { name: body.name, attributes: new Map(), indexes: new Set(), documents: new Map() }); return {}; }
    const col = db.get(p[2]) || refuse(404, 'Collection not found');
    const queries = [...url.searchParams].filter(([k]) => k.startsWith('queries')).map(([, v]) => v);
    if (p[3] === 'attributes') {
      if (method === 'GET') return { total: col.attributes.size, attributes: [...col.attributes.values()] };
      if (col.attributes.has(body.key)) refuse(409, 'exists');
      col.attributes.set(body.key, { key: body.key, type: p[4] === 'float' ? 'double' : 'string', size: body.size, status: 'available' });
      return {};
    }
    if (p[3] === 'indexes') { if (col.indexes.has(body.key)) refuse(409, 'exists'); col.indexes.add(body.key); return {}; }
    if (state.fail && state.fail(method, p[2])) refuse(500, 'stand-in failure');
    if (p[4]) {
      const row = col.documents.get(p[4]);
      if (method === 'GET') { calls.reads++; return row || refuse(404, 'Document not found'); }
      if (!row) refuse(404, 'Document not found');
      if (method === 'DELETE') { col.documents.delete(p[4]); return {}; }
      check(col, body.data); Object.assign(row, body.data); return row;
    }
    if (method === 'GET') { const documents = select(col, queries); calls.reads += documents.length; return { total: documents.length, documents }; }
    if (method === 'POST') { check(col, body.data); if (col.documents.has(body.documentId)) refuse(409, 'exists'); const row = { ...body.data, $id: body.documentId }; col.documents.set(row.$id, row); return row; }
    if (method === 'PUT') {
      if (body.documents.length > 1000) refuse(400, 'too many rows');
      body.documents.forEach((r) => check(col, r));
      body.documents.forEach((r) => col.documents.set(r.$id, { ...r }));
      calls.upserts++; calls.rowsWritten += body.documents.length;
      return { total: body.documents.length, documents: body.documents };
    }
    const gone = select(col, [...(body.queries || queries), JSON.stringify({ method: 'limit', values: [1000] })]);
    gone.forEach((r) => col.documents.delete(r.$id));
    return { total: gone.length, documents: gone };
  };
  state.server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    if (state.drop && state.drop()) return req.socket.destroy(); // a lost connection
    let code = 200, out;
    try { out = route(req.method, new URL(req.url, 'http://x'), raw ? JSON.parse(raw) : {}); } catch (e) { code = e.code || 500; out = { message: e.message, code }; }
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(out));
  });
  state.start = () => new Promise((r) => state.server.listen(0, '127.0.0.1', () => r('http://127.0.0.1:' + state.server.address().port + '/v1')));
  state.rows = (table, db = 'pos_readable') => [...dbs.get(db).get(table).documents.values()];
  return state;
}
module.exports = { fakeAppwrite };
