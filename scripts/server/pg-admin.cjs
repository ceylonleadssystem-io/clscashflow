'use strict';
// The administration data on our own server: administrators, audit log, feature board and the short-lived connection requests of kitchen displays
// and diagnostics. One readable table each, in the schema "admin", apart from the customers' data. The code that uses them (netlify/lib/admin-store.js,
// kds-store.js, diagnostics-store.js and the kanban-board function) was written for Appwrite's Databases class, so this offers the calls they use under
// the same names, with the same answers and error codes. Anything else is refused, never ignored.
const TABLES = {
  admins: { email: 'text not null unique', name: 'text', role: "text not null default 'admin'", passwordHash: 'text not null', active: 'boolean not null default true', failedAttempts: 'integer not null default 0', lockedUntil: 'timestamptz', lastLoginAt: 'timestamptz' },
  audit_log: { at: 'timestamptz not null', adminEmail: 'text', action: 'text not null', target: 'text', detail: 'text' },
  kanban_cards: { issue: 'integer', title: 'text not null', status: 'text not null', lastUpdateAt: 'timestamptz' },
  kanban_updates: { cardId: 'text not null references admin.kanban_cards on delete cascade', message: 'text not null', author: 'text', at: 'timestamptz not null' },
  kds_pairs: { key: 'text not null', offer: 'text not null', answer: 'text', pairId: 'text', createdAt: 'timestamptz not null' },
  diag_signals: { uid: 'text not null', requestId: 'text not null', offer: 'text not null', answer: 'text', createdAt: 'timestamptz not null' }
};
const snake = (name) => name.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase());
// "number" keeps the order in which the rows were made
const SCHEMA = ['create schema if not exists admin',
  ...Object.entries(TABLES).map(([name, columns]) => `create table if not exists admin.${name} (id text primary key, number bigint generated always as identity, ${Object.entries(columns).map(([c, type]) => snake(c) + ' ' + type).join(', ')})`),
  'create index if not exists audit_log_at on admin.audit_log (at desc)', 'create index if not exists kanban_updates_card on admin.kanban_updates (card_id, at)'].join(';\n');
const refuse = (code, type, message) => Object.assign(new Error(message), { code, type });

function createAdminDb(pool) {
  const known = (name) => { if (!Object.hasOwn(TABLES, name)) throw new Error('not an administration table: ' + name); return 'admin.' + name; };
  const column = (name, key) => { if (!Object.hasOwn(TABLES[name], key)) throw new Error('unknown column ' + key + ' in ' + name); return snake(key); };
  const toDoc = (name, row) => {
    const doc = { $id: row.id };
    for (const key of Object.keys(TABLES[name])) { const value = row[snake(key)]; doc[key] = value instanceof Date ? value.toISOString() : value; }
    return doc;
  };
  const one = (name, rows) => { if (!rows.length) throw refuse(404, 'document_not_found', 'There is no such record.'); return toDoc(name, rows[0]); };
  return {
    migrate: (client) => client.query(SCHEMA),
    // connection requests are only good for 10 minutes; most are removed when they are used
    cleanUp: () => pool.query("delete from admin.kds_pairs where created_at < now() - interval '1 hour'; delete from admin.diag_signals where created_at < now() - interval '1 hour'"),
    async getDocument(_db, name, id) { return one(name, (await pool.query(`select * from ${known(name)} where id = $1`, [id])).rows); },
    async createDocument(_db, name, id, data) {
      const into = known(name), keys = Object.keys(data), columns = ['id', ...keys.map((k) => column(name, k))];
      try { return one(name, (await pool.query(`insert into ${into} (${columns}) values (${columns.map((_, i) => '$' + (i + 1))}) returning *`, [id, ...keys.map((k) => data[k])])).rows); }
      catch (error) { if (error.code === '23505') throw refuse(409, 'document_already_exists', 'This record exists already.'); throw error; }
    },
    async updateDocument(_db, name, id, data) {
      const keys = Object.keys(data);
      return one(name, (await pool.query(`update ${known(name)} set ${keys.map((k, i) => column(name, k) + ' = $' + (i + 2))} where id = $1 returning *`, [id, ...keys.map((k) => data[k])])).rows);
    },
    async deleteDocument(_db, name, id) { one(name, (await pool.query(`delete from ${known(name)} where id = $1 returning *`, [id])).rows); },
    // queries: what Query.equal, limit, orderAsc, orderDesc and cursorAfter of node-appwrite make
    async listDocuments(_db, name, queries = []) {
      const from = known(name), where = [], values = [], value = (v) => '$' + values.push(v);
      let order = 'number', way = 'asc', limit = 25, after = null;
      for (const { method, attribute, values: given } of queries.map((q) => JSON.parse(q))) {
        if (method === 'equal') where.push(`${column(name, attribute)} = any(${value(given)})`);
        else if (method === 'limit') limit = Number(given[0]);
        else if (method === 'orderAsc' || method === 'orderDesc') { order = column(name, attribute); way = method === 'orderAsc' ? 'asc' : 'desc'; }
        else if (method === 'cursorAfter') after = given[0];
        else throw new Error('this query is not supported here: ' + method);
      }
      if (after !== null) where.push(`(${order}, number) ${way === 'asc' ? '>' : '<'} (select ${order}, number from ${from} where id = ${value(after)})`);
      const { rows } = await pool.query(`select * from ${from}${where.length ? ' where ' + where.join(' and ') : ''} order by ${order} ${way}, number ${way} limit ${value(limit)}`, values);
      return { total: rows.length, documents: rows.map((row) => toDoc(name, row)) };
    }
  };
}

module.exports = { createAdminDb };
