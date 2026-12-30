'use strict';

// Copies the POS data of every business into the readable tables (netlify/lib/readable-tables.js), one way only.
//   - A business is read only when its document was saved since the last copy.
//   - Only rows that are new or different are written, and rows that are gone from the POS are removed. What was copied is remembered as one
//     hash per row in users/{uid}/readableCopy/state, which the account delete clears together with the rest of the business.
//   - Rows are noted in that state before they are written, so a run that is cut off never leaves a row nobody knows about.
//   - A run stops at its time budget and the next one carries on where it stopped.
//   - A business whose account was deleted loses its readable rows in the next run.
const crypto = require('crypto');
const { TABLES, rowsOf, businessRow, rowId } = require('./readable-tables');

const DATABASE_ID = process.env.APPWRITE_READABLE_DATABASE_ID || 'pos_readable';
const WRITE_BATCH = 500; // Appwrite takes up to 1,000 rows in one request (Pro)
const DELETE_BATCH = 100; // the most values one query may list
const DATA_TABLES = Object.keys(TABLES).filter(function(t) { return t !== 'businesses'; });

const hashOf = function(row) { return crypto.createHash('sha256').update(JSON.stringify(row)).digest('hex').slice(0, 10); };
const batches = function(items, size) { const out = []; for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size)); return out; };

// Copies one business. Returns { done, written, removed }; done is false when the time ran out.
async function copyBusiness(uid, deps, outOfTime) {
  const source = await deps.load(uid);
  if (!source) return { done: true, written: 0, removed: 0 };
  const known = (await deps.getState(uid)) || {}, wanted = rowsOf(uid, source.payload);
  const writes = [], removals = [];
  for (const table of DATA_TABLES) {
    const had = known[table] = known[table] || {}, now = new Set();
    const changed = wanted[table].filter(function(row) { now.add(row.$id); return had[row.$id] !== hashOf(row); });
    changed.forEach(function(row) { had[row.$id] = ''; });
    batches(changed, WRITE_BATCH).forEach(function(rows) { writes.push({ table, rows }); });
    batches(Object.keys(had).filter(function(id) { return !now.has(id); }), DELETE_BATCH).forEach(function(ids) { removals.push({ table, ids }); });
  }
  let written = 0, removed = 0, done = true;
  if (writes.length || removals.length) {
    await deps.putState(uid, known);
    try {
      for (const { table, ids } of removals) {
        if (outOfTime()) { done = false; break; }
        await deps.removeRows(table, ids);
        ids.forEach(function(id) { delete known[table][id]; });
        removed += ids.length;
      }
      for (const { table, rows } of writes) {
        if (!done || outOfTime()) { done = false; break; }
        await deps.putRows(table, rows);
        rows.forEach(function(row) { known[table][row.$id] = hashOf(row); });
        written += rows.length;
      }
    } finally { await deps.putState(uid, known); } // keeps what did succeed
  }
  if (done) await deps.putRows('businesses', [businessRow(uid, source.payload, source.stamp, deps.now())]);
  return { done, written, removed };
}

async function runCopy(deps, options) {
  const budget = (options && options.budgetMs) || 20000, log = (options && options.log) || { info() {}, warn() {}, error() {} };
  const started = deps.now(), outOfTime = function() { return deps.now() - started > budget; };
  const copied = await deps.listCopied(); // null: the readable database has not been created yet
  if (!copied) return { skipped: 'no-database' };
  const stamps = await deps.sourceStamps();
  const result = { businesses: stamps.size, copied: 0, written: 0, removed: 0, deleted: 0, failed: 0, left: 0 };
  // an empty list means the listing went wrong, not that every business was deleted
  if (stamps.size) for (const uid of copied.keys()) {
    if (stamps.has(uid) || outOfTime()) continue;
    try { await deps.removeBusiness(uid); result.deleted++; } catch (error) { result.failed++; log.error('readable rows of a deleted business could not be removed', error, { uid }); }
  }
  const due = [...stamps].filter(function(e) { return (copied.get(e[0]) || {}).stamp !== e[1]; })
    .sort(function(a, b) { return String((copied.get(a[0]) || {}).at || '').localeCompare(String((copied.get(b[0]) || {}).at || '')); }); // longest waiting first
  for (const [uid] of due) {
    if (outOfTime()) { result.left++; continue; }
    try {
      // named before its first row is written, so its rows can always be found and removed
      if (!copied.has(uid)) await deps.putRows('businesses', [businessRow(uid, null, '', deps.now())]);
      const r = await copyBusiness(uid, deps, outOfTime);
      result.written += r.written; result.removed += r.removed;
      if (r.done) result.copied++; else result.left++;
    } catch (error) { result.failed++; log.error('readable copy failed for a business', error, { uid }); }
  }
  return result;
}

// Live access built on the shared Appwrite helpers.
function realDeps(lib) {
  const { Query } = require('node-appwrite');
  const db = function() { return lib.databases(); };
  const pages = async function(database, table, queries) {
    const out = [];
    for (let cursor = ''; ;) {
      const page = await db().listDocuments(database, table, queries.concat([Query.limit(100)], cursor ? [Query.cursorAfter(cursor)] : []));
      out.push(...page.documents);
      if (page.documents.length < 100) return out;
      cursor = page.documents[page.documents.length - 1].$id;
    }
  };
  return {
    now: function() { return Date.now(); },
    async listCopied() {
      try {
        const rows = await pages(DATABASE_ID, 'businesses', []);
        return new Map(rows.map(function(r) { return [r.businessId, { stamp: r.sourceStamp, at: r.lastCopied }]; }));
      } catch (error) { if (error && error.code === 404) return null; throw error; }
    },
    // when each business' document was last saved; one that has not moved to the POS database yet is still listed from the main one
    async sourceStamps() {
      const out = new Map();
      const stores = [[lib.POS_DATABASE_ID, lib.POS_COLLECTION_ID]];
      if (process.env.APPWRITE_POS_FALLBACK !== 'off') stores.push([lib.DATABASE_ID, lib.COLLECTION_ID]);
      for (const [database, table] of stores)
        for (const row of await pages(database, table, [Query.equal('docId', ['main']), Query.select(['$id', 'path', 'updatedAt'])])) {
          const uid = (String(row.path || '').match(/^users\/([^/]+)\/pos$/) || [])[1];
          if (uid && !out.has(uid)) out.set(uid, row.updatedAt || '');
        }
      return out;
    },
    async load(uid) {
      const path = 'users/' + uid + '/pos', doc = await lib.getDocument(path, 'main');
      if (!doc) return null;
      let payload = (doc.data && doc.data.payload) || {};
      if (payload.salesSplit) {
        const byId = new Map();
        (await lib.queryDocuments(path + '/main/sales', { fetchLimit: 1000 })).forEach(function(m) { ((m.data && m.data.rows) || []).forEach(function(s) { byId.set(s.id || s.receipt, s); }); });
        payload = Object.assign({}, payload, { sales: [...byId.values()] });
      }
      return { payload, stamp: doc.stamp || '' };
    },
    async getState(uid) { const doc = await lib.getDocument('users/' + uid + '/readableCopy', 'state'); return doc && doc.data && doc.data.rows || null; },
    async putState(uid, rows) { await lib.upsertDocument('users/' + uid + '/readableCopy', 'state', { rows }, false); },
    async putRows(table, rows) { await db().upsertDocuments(DATABASE_ID, table, rows); },
    async removeRows(table, ids) { await db().deleteDocuments(DATABASE_ID, table, [Query.equal('$id', ids)]); },
    async removeBusiness(uid) {
      for (const table of DATA_TABLES)
        for (;;) {
          const page = await db().listDocuments(DATABASE_ID, table, [Query.equal('businessId', [uid]), Query.select(['$id']), Query.limit(DELETE_BATCH)]);
          if (!page.documents.length) break;
          await db().deleteDocuments(DATABASE_ID, table, [Query.equal('$id', page.documents.map(function(r) { return r.$id; }))]);
        }
      await lib.deleteDocument('users/' + uid + '/readableCopy', 'state');
      await db().deleteDocuments(DATABASE_ID, 'businesses', [Query.equal('$id', [rowId(uid, 'businesses', uid)])]); // last: a run that fails is repeated
    }
  };
}

module.exports = { runCopy, realDeps, DATABASE_ID };
