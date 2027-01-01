'use strict';
// Keeps the documents in PostgreSQL instead of Appwrite, in normal tables that can be read and queried. Nothing is compressed or split.
//   documents   one row per document (profiles, invoices, settings ...), its data as plain JSON
//   pos.*       the POS data of every business: one table per list (pos.sales, pos.products ...), one row per record, one column per value.
//               The items, split payments and refunds of a record are rows of their own (pos.sale_lines, pos.order_lines ...).
// The columns of pos.* come from pos-tables.json, which is generated from the POS app's own table definitions (pos-react/src/db/tables).
// New columns are added by themselves at the start. Never rename one, remove one or change its type without moving the saved values first.
// Whatever does not fit its column exactly (an unknown field, a text where a number belongs) is kept in the row's "extra" column, so a document
// always comes back as it was saved. In documents, a list that lives in a table is marked { "$table": "sales" }.
//
// netlify/lib/appwrite.js calls this through useStore(); permissions, merging and filtering stay there.
const crypto = require('node:crypto');
const path = require('node:path');
const { siteUrl } = require('../../netlify/lib/security');
const { createImages } = require('./images.cjs');
const { createAdminDb } = require('./pg-admin.cjs');
const POS = require('./pos-tables.json');

const LINE = { id: 'string', productId: 'string', key: 'string', name: 'string', code: 'string', category: 'string', type: 'string', qty: 'number', price: 'number', cost: 'number', basePrice: 'number', image: 'string', modifiers: 'json', recipe: 'json', isDiscount: 'boolean', isServiceCharge: 'boolean' };
const CHILDREN = {
  sales: { lines: ['sale_lines', LINE], payments: ['sale_payments', { method: 'string', amount: 'number' }], refunds: ['sale_refunds', { id: 'string', amount: 'number', at: 'string', reason: 'string', type: 'string', by: 'string', method: 'string', lines: 'json' }] },
  openOrders: { lines: ['order_lines', LINE] },
  voidOrders: { lines: ['void_order_lines', LINE] },
  kitchenTickets: { lines: ['kitchen_ticket_lines', LINE] }
};

const snake = (key) => key.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
const SQL_TYPE = { string: 'text', number: 'numeric', boolean: 'boolean', json: 'json', time: 'timestamptz' }; // json, not jsonb: it keeps the order of the keys, which the POS compares
const isTime = (key) => /(At|^at|^clockIn|^clockOut)$/.test(key);
function columnsOf(fields, prefix) {
  return Object.entries(fields).map(([key, type]) => ({ key, type: type === 'string' && isTime(key) ? 'time' : type, column: (prefix && key === 'id' ? 'line_' : '') + snake(key) }));
}
const TABLES = new Map(Object.entries(POS).map(([list, t]) => [list, {
  list, name: t.table, columns: columnsOf(t.fields).filter((c) => c.key !== 'id'),
  children: Object.entries(CHILDREN[list] || {}).map(([key, [name, fields]]) => ({ key, name, columns: columnsOf(fields, true) }))
}]));
const q = (name) => '"' + name.replace(/"/g, '""') + '"';
const table = (t) => 'pos.' + q(t.name);

// ---- values <-> columns
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// [what goes into the column, whether reading the column gives back exactly this value]
function encode(type, value) {
  if (value === null || value === undefined) return [null, false];
  if (type === 'json') return [value, true];
  if (type === 'boolean') return typeof value === 'boolean' ? [value, true] : [null, false];
  if (type === 'number') {
    if (typeof value === 'number') return [value, true];
    const n = typeof value === 'string' && value.trim() ? Number(value) : NaN;
    return [Number.isFinite(n) ? n : null, false];
  }
  if (type === 'time') {
    const t = typeof value === 'string' && /^\d{4}-\d\d-\d\d/.test(value) ? new Date(value) : new Date(NaN);
    return t.getTime() > Date.UTC(1000, 0) ? [t.toISOString(), t.toISOString() === value] : [null, false]; // not a date, or a year 0 that PostgreSQL refuses
  }
  return typeof value === 'object' ? [null, false] : [String(value), typeof value === 'string'];
}
function toRow(columns, item, skip) {
  const row = {}, extra = {}, known = new Set(skip);
  for (const c of columns) {
    known.add(c.key);
    if (!Object.prototype.hasOwnProperty.call(item, c.key)) { row[c.column] = null; continue; }
    const [value, exact] = encode(c.type, item[c.key]);
    row[c.column] = value;
    if (!exact) extra[c.key] = item[c.key];
  }
  for (const key of Object.keys(item)) if (!known.has(key)) extra[key] = item[key];
  row.extra = Object.keys(extra).length ? extra : null;
  return row;
}
function fromRow(columns, row) {
  const item = {};
  for (const c of columns) if (row[c.column] !== null && row[c.column] !== undefined) item[c.key] = row[c.column];
  return Object.assign(item, row.extra);
}

// Same content, same hash, whatever the order of the keys.
function canonical(v) {
  if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
  return isObject(v) ? '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + canonical(v[k])).join(',') + '}' : JSON.stringify(v);
}
const hashOf = (item) => crypto.createHash('sha1').update(canonical(item)).digest('base64');

// PostgreSQL cannot hold a zero character or half an emoji: those are dropped or replaced.
function storable(value) {
  if (!/\\u(0000|d[89a-f])/i.test(JSON.stringify(value))) return value;
  const fix = (v) => (typeof v === 'string' ? v.replace(/\0/g, '').toWellFormed() : Array.isArray(v) ? v.map(fix) : isObject(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [fix(k), fix(x)])) : v);
  return fix(value);
}

// ---- a business document <-> rows
// A list goes into its table when every entry is an object; anything else stays in the document as it is.
function split(data) {
  const payload = Object.assign({}, data.payload), lists = new Map();
  for (const [list, t] of TABLES) {
    const items = payload[list];
    if (!Array.isArray(items) || !items.every(isObject)) continue;
    const seen = new Set();
    lists.set(list, items.map((item, index) => {
      let id = typeof item.id === 'string' && item.id ? item.id : item.id == null || item.id === '' ? '#' + index : String(item.id);
      while (seen.has(id)) id += '#'; // the POS does not repeat ids, but a row must never be lost to one
      seen.add(id);
      const children = t.children.filter((c) => Array.isArray(item[c.key]) && item[c.key].every(isObject));
      const row = toRow(t.columns, item, ['id', ...children.map((c) => c.key)]);
      if (id !== item.id) row.extra = Object.assign({}, row.extra, { $id: 'id' in item ? item.id : undefined, $noId: !('id' in item) || undefined });
      const empty = children.filter((c) => !item[c.key].length).map((c) => c.key); // no rows would look like "no such field"
      if (empty.length) row.extra = Object.assign({}, row.extra, { $empty: empty });
      return { id, hash: hashOf(item), row, children: children.map((c) => ({ child: c, rows: item[c.key].map((x) => toRow(c.columns, x)) })) };
    }));
    payload[list] = { $table: t.name };
  }
  return { document: Object.assign({}, data, { payload }), lists };
}
function join(document, rowsOf) {
  const payload = Object.assign({}, document.payload);
  for (const [list, t] of TABLES) {
    if (!isObject(payload[list]) || payload[list].$table !== t.name) continue;
    const { rows, children } = rowsOf(t);
    payload[list] = rows.map((row) => {
      const item = Object.assign({ id: row.id }, fromRow(t.columns, row)), { $id, $noId, $empty } = item;
      if ($id !== undefined) item.id = $id;
      if ($noId) delete item.id;
      delete item.$id; delete item.$noId; delete item.$empty;
      for (const key of $empty || []) item[key] = [];
      for (const c of t.children) { const found = children.get(c.name).get(row.id); if (found) item[c.key] = found.map((x) => fromRow(c.columns, x)); }
      return item;
    });
  }
  return Object.assign({}, document, { payload });
}

// The place of every row in its list. New rows get a number before, after or between the others, so one new sale at the top does not
// rewrite all sales; only when that is impossible is the whole list numbered again.
function places(ids, old) {
  const renumbered = () => ids.map((_, i) => i + 1), out = ids.map((id) => old.get(id));
  let last = -Infinity;
  for (const place of out) if (place !== undefined) { if (place <= last) return renumbered(); last = place; }
  for (let i = 0; i < out.length; i++) {
    if (out[i] !== undefined) continue;
    let end = i; while (end < out.length && out[end] === undefined) end++;
    const before = i ? out[i - 1] : undefined, after = out[end], count = end - i;
    for (let n = 0; n < count; n++) {
      const place = before === undefined && after === undefined ? n + 1 : before === undefined ? after - count + n : after === undefined ? before + n + 1 : before + ((after - before) * (n + 1)) / (count + 1);
      if ((i + n > 0 && place <= out[i + n - 1]) || (after !== undefined && place >= after)) return renumbered();
      out[i + n] = place;
    }
  }
  return out;
}

// ---- the database
const isBusiness = (path, id) => id === 'main' && /^users\/[^/]+\/pos$/.test(path);
const accountOf = (path) => path.split('/')[1];

function schemaSql() {
  const sql = ['create schema if not exists pos',
    'create table if not exists documents (path text not null, doc_id text not null, owner_uid text, email text, data json not null, created_at timestamptz not null, updated_at timestamptz not null, primary key (path, doc_id))',
    'create index if not exists documents_owner on documents (owner_uid)'];
  const add = (name, columns) => columns.forEach((c) => sql.push(`alter table ${name} add column if not exists ${q(c.column)} ${SQL_TYPE[c.type]}`));
  for (const t of TABLES.values()) {
    sql.push(`create table if not exists ${table(t)} (account_id text not null, id text not null, primary key (account_id, id))`);
    add(table(t), t.columns);
    sql.push(`alter table ${table(t)} add column if not exists extra json, add column if not exists place double precision not null, add column if not exists row_hash text not null`);
    for (const c of t.children) {
      sql.push(`create table if not exists ${table(c)} (account_id text not null, parent_id text not null, line integer not null, primary key (account_id, parent_id, line), foreign key (account_id, parent_id) references ${table(t)} (account_id, id) on delete cascade)`);
      add(table(c), c.columns);
      sql.push(`alter table ${table(c)} add column if not exists extra json`);
    }
  }
  return sql;
}

// pg gives these as text; the POS expects numbers and ISO times. The number is exact: PostgreSQL keeps every digit that was written.
function createStore(pool, accounts, images) {
  const { types } = require('pg');
  const toDate = types.getTypeParser(1184), PARSE = { 1700: Number, 1184: (v) => toDate(v).toISOString() };
  const typed = { getTypeParser: (oid, format) => PARSE[oid] || types.getTypeParser(oid, format) };
  const run = (client, text, values) => client.query({ text, values, types: typed });
  async function transaction(mode, work) {
    const client = await pool.connect();
    let broken;
    try {
      await client.query('begin ' + mode);
      const out = await work(client);
      await client.query('commit');
      return out;
    } catch (error) { await client.query('rollback').catch((e) => { broken = e; }); throw error; } finally { client.release(broken); }
  }
  // one moment in time for the document and all its rows, also while another device saves
  const adminDb = createAdminDb(pool);
  const reading = (work) => transaction('isolation level repeatable read read only', work);

  async function hydrate(client, doc) {
    const stamp = doc.updated_at, payload = doc.data && doc.data.payload;
    if (!isBusiness(doc.path, doc.doc_id) || !isObject(payload)) return { id: doc.doc_id, data: doc.data, stamp };
    const account = accountOf(doc.path), found = new Map();
    for (const t of TABLES.values()) {
      if (!isObject(payload[t.list]) || payload[t.list].$table !== t.name) continue;
      const children = new Map();
      for (const c of t.children) {
        const byParent = new Map();
        for (const row of (await run(client, `select * from ${table(c)} where account_id = $1 order by parent_id, line`, [account])).rows) { if (!byParent.has(row.parent_id)) byParent.set(row.parent_id, []); byParent.get(row.parent_id).push(row); }
        children.set(c.name, byParent);
      }
      found.set(t.name, { rows: (await run(client, `select * from ${table(t)} where account_id = $1 order by place`, [account])).rows, children });
    }
    return { id: doc.doc_id, data: join(doc.data, (t) => found.get(t.name)), stamp };
  }

  const insert = (client, name, columns, key, rows) => {
    const names = columns.map(q), rest = columns.filter((c) => !key.includes(c)).map((c) => `${q(c)} = excluded.${q(c)}`);
    return client.query(`insert into ${name} (${names}) select ${names} from json_populate_recordset(null::${name}, $1::json) on conflict (${key.map(q)}) do update set ${rest}`, [JSON.stringify(rows)]);
  };

  async function saveRows(client, account, lists) {
    const all = [...TABLES.values()], old = new Map(all.map((t) => [t.name, new Map()]));
    const now = await client.query(all.map((t) => `select '${t.name}' as t, id, place, row_hash from ${table(t)} where account_id = $1`).join(' union all '), [account]);
    for (const row of now.rows) old.get(row.t).set(row.id, row);
    let written = 0;
    for (const t of all) {
      const items = lists.get(t.list) || [], had = old.get(t.name), ids = items.map((i) => i.id), wanted = new Set(ids);
      const gone = [...had.keys()].filter((id) => !wanted.has(id));
      if (gone.length) await client.query(`delete from ${table(t)} where account_id = $1 and id = any($2)`, [account, gone]); // its lines go with it
      const at = places(ids, new Map([...had].map(([id, r]) => [id, r.place])));
      const changed = items.map((item, i) => ({ item, place: at[i], was: had.get(item.id) })).filter((x) => !x.was || x.was.row_hash !== x.item.hash || x.was.place !== x.place);
      if (!changed.length) continue;
      written += changed.length;
      await insert(client, table(t), ['account_id', 'id', ...t.columns.map((c) => c.column), 'extra', 'place', 'row_hash'], ['account_id', 'id'],
        changed.map((x) => Object.assign({ account_id: account, id: x.item.id, place: x.place, row_hash: x.item.hash }, x.item.row)));
      for (const c of t.children) {
        await client.query(`delete from ${table(c)} where account_id = $1 and parent_id = any($2)`, [account, changed.map((x) => x.item.id)]);
        const rows = changed.flatMap((x) => (x.item.children.find((k) => k.child === c) || { rows: [] }).rows.map((row, line) => Object.assign({ account_id: account, parent_id: x.item.id, line }, row)));
        if (rows.length) await insert(client, table(c), ['account_id', 'parent_id', 'line', ...c.columns.map((k) => k.column), 'extra'], ['account_id', 'parent_id', 'line'], rows);
      }
    }
    return written;
  }

  return {
    accounts, images, adminDb,
    ping: () => pool.query('select 1'),
    async migrate() { await transaction('', async (client) => { await client.query("select pg_advisory_xact_lock(hashtext('ceylonry schema'))"); await client.query(schemaSql().join(';\n')); await accounts.migrate(client); await images.migrate(client); await adminDb.migrate(client); }); },
    // every document of one account except its profile, for deleting the account
    rowsOf: async (uid) => (await run(pool, 'select path, doc_id from documents where path = $1 or starts_with(path, $2)', ['users/' + uid, 'users/' + uid + '/'])).rows.map((r) => ({ path: r.path, docId: r.doc_id })),
    get: (path, id) => reading(async (client) => { const { rows } = await run(client, 'select * from documents where path = $1 and doc_id = $2', [path, id]); return rows.length ? hydrate(client, rows[0]) : null; }),
    async head(path, id) {
      const { rows } = await run(pool, 'select owner_uid, updated_at from documents where path = $1 and doc_id = $2', [path, id]);
      return rows.length ? { exists: true, stamp: rows[0].updated_at, path, id, ownerUid: rows[0].owner_uid || '' } : { exists: false, stamp: '' };
    },
    async stamps(path, limit) { return new Map((await run(pool, 'select doc_id, updated_at from documents where path = $1 order by created_at, doc_id limit $2', [path, limit])).rows.map((r) => [r.doc_id, r.updated_at])); },
    list: (path, limit) => reading(async (client) => { const out = []; for (const row of (await run(client, 'select * from documents where path = $1 order by created_at, doc_id limit $2', [path, limit])).rows) out.push(await hydrate(client, row)); return out; }),
    // returns how many rows of pos.* were written
    save: (path, id, data, meta) => transaction('', async (client) => {
      await client.query('select pg_advisory_xact_lock(hashtext($1))', [path + '\n' + id]); // two saves of one document: one after the other
      data = storable(data);
      const business = isBusiness(path, id), parts = business && isObject(data.payload) ? split(data) : { document: data, lists: new Map() };
      await client.query('insert into documents (path, doc_id, owner_uid, email, data, created_at, updated_at) values ($1, $2, $3, $4, $5, $7, $6) on conflict (path, doc_id) do update set owner_uid = excluded.owner_uid, email = excluded.email, data = excluded.data, updated_at = excluded.updated_at',
        [path, id, meta.ownerUid, meta.email, JSON.stringify(parts.document), meta.now, meta.created || meta.now]);
      return business ? saveRows(client, accountOf(path), parts.lists) : 0;
    }),
    remove: (path, id) => transaction('', async (client) => {
      await client.query('select pg_advisory_xact_lock(hashtext($1))', [path + '\n' + id]);
      await client.query('delete from documents where path = $1 and doc_id = $2', [path, id]);
      if (isBusiness(path, id)) for (const t of TABLES.values()) await client.query(`delete from ${table(t)} where account_id = $1`, [accountOf(path)]);
    })
  };
}

// Connects, creates missing tables and columns, and makes netlify/lib/appwrite.js use this store. systemd sets STATE_DIRECTORY (setup.sh).
async function start(lib, connectionString, dataDir = process.env.STATE_DIRECTORY) {
  const { Pool } = require('pg');
  const pool = new Pool({ connectionString, max: 10 });
  pool.on('error', (error) => console.error('database connection lost', error.message)); // the pool opens a new one
  const images = createImages(pool, { dir: dataDir && path.join(dataDir, 'images'), site: siteUrl });
  const store = createStore(pool, require('./pg-accounts.cjs').createAccounts(pool, { adminEmail: lib.ADMIN_EMAIL }), images);
  await store.migrate();
  const cleanUp = () => Promise.all([store.accounts.cleanUp(), store.adminDb.cleanUp()]).catch((error) => console.error('old sign-ins could not be removed', error.message));
  await cleanUp();
  setInterval(cleanUp, 3600000).unref();
  lib.useStore(store);
  return { pool, store };
}

module.exports = { TABLES, split, join, places, storable, schemaSql, createStore, start };
