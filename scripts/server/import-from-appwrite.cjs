'use strict';
// Copies everything from Appwrite to our own server: accounts (with their passwords and Google links), documents, pictures, administrators and
// their audit log. It only ever reads from Appwrite. Temporary: goes away together with Appwrite. How to use it: docs/migration/moving-the-data.md
//   node import-from-appwrite.cjs           only looks: reads everything, reports what there is and what cannot be read, writes nothing
//   node import-from-appwrite.cjs --apply   copies. The first time into an EMPTY database; after that it copies only what changed in Appwrite.
// Every document is read back and compared after it is saved, and at the end the sales of every business are counted in PostgreSQL.
// The table import.copied says what came from where. What was changed on our server after it was copied is never overwritten, but reported.
const { isDeepStrictEqual } = require('node:util');
const { Query, Storage } = require('node-appwrite');
const { storable } = require('./pg-store.cjs');

const BUCKET = process.env.APPWRITE_IMAGES_BUCKET_ID || 'pos-images';
const ADMIN_DB = process.env.APPWRITE_ADMIN_DATABASE_ID || 'pos_admin';
const PICTURE_LINK = /https?:\/\/[\w.:-]+\/v1\/storage\/buckets\/([\w.-]+)\/files\/([\w.-]+)\/(?:view|preview|download)(?:\?[\w=&.%~-]*)?/g;
const ADMIN_FIELDS = { admins: ['email', 'name', 'role', 'passwordHash', 'active', 'failedAttempts', 'lockedUntil', 'lastLoginAt'], audit_log: ['at', 'adminEmail', 'action', 'target', 'detail'] };
const SCHEMA = `create schema if not exists import;
create table if not exists import.copied (kind text not null, source text not null, target text not null default '', stamp text, site text, sales integer, total numeric, primary key (kind, source))`;

const json = (value) => JSON.parse(JSON.stringify(value));
const gone = (error) => !!error && error.code === 404;
const iso = (...values) => { for (const v of values) { const t = new Date(v || NaN); if (!isNaN(t)) return t.toISOString(); } return null; };
const business = (path, id) => (id === 'main' && (/^users\/([^/]+)\/pos$/.exec(path) || [])[1]) || null;

// Appwrite is busy, limits the speed or the connection drops: wait and ask again. Anything else is a real answer.
async function patient(ask, wait = 1000) {
  for (let turn = 1; ; turn++) {
    try { return await ask(); } catch (error) {
      const passing = error && (error.code === 429 || error.code >= 500 || error.code === 0 || /fetch failed|ECONN|ETIMEDOUT|socket/i.test(String(error.message) + String(error.cause && error.cause.code)));
      if (!passing || turn === 6) throw error;
      await new Promise((r) => setTimeout(r, wait * 2 ** (turn - 1)));
    }
  }
}

// Every answer of Appwrite takes about 0.3 seconds, so eight things are asked at the same time.
async function each(items, work) {
  const rest = items[Symbol.iterator]();
  await Promise.all(Array.from({ length: 8 }, async () => { for (const item of rest) await work(item); }));
}

// what the sales list of a business adds up to, to be compared with what PostgreSQL adds up
function salesOf(data) {
  const sales = data && data.payload && data.payload.sales;
  if (!Array.isArray(sales) || !sales.every((s) => s && typeof s === 'object' && !Array.isArray(s))) return { sales: 0, total: 0 };
  return { sales: sales.length, total: sales.reduce((sum, s) => sum + (Number(typeof s.total === 'boolean' ? 0 : s.total) || 0), 0) };
}

// apply: { pool, store, site }, or null to only look
async function importAll(lib, apply, { log = console.log, wait } = {}) {
  const ask = (work) => patient(work, wait), problems = [], report = {};
  const count = (name, n = 1) => { report[name] = (report[name] || 0) + n; };
  const problem = (text) => { problems.push(text); log('PROBLEM  ' + text); };
  const storage = new Storage(lib.serverClient()), { pool, store, site } = apply || {};
  async function* pages(list, size) {
    for (let after = null; ;) {
      const rows = await ask(() => list([Query.limit(size), ...(after ? [Query.cursorAfter(after)] : [])]));
      yield* rows;
      if (rows.length < size) return;
      after = rows[rows.length - 1].$id;
    }
  }
  const all = async (list, size = 100) => { const out = []; for await (const row of pages(list, size)) out.push(row); return out; };
  const mark = (kind, source, more = {}) => pool.query('insert into import.copied (kind, source, target, stamp, site, sales, total) values ($1, $2, $3, $4, $5, $6, $7) on conflict (kind, source) do update set target = excluded.target, stamp = excluded.stamp, site = excluded.site, sales = excluded.sales, total = excluded.total',
    [kind, source, more.target || '', more.stamp || null, more.site || null, more.sales ?? null, more.total ?? null]);
  const marked = async (kind) => new Map(apply ? (await pool.query('select * from import.copied where kind = $1', [kind])).rows.map((r) => [r.source, r]) : []);
  const unmark = (kind, source) => pool.query('delete from import.copied where kind = $1 and source = $2', [kind, source]);

  // ---- what is in Appwrite. Everything is listed before anything is written: a wrong key or project stops here.
  const users = await all(async (q) => (await lib.users().list(q)).users);
  const identities = await all(async (q) => (await lib.users().listIdentities(q)).identities);
  const stores = [lib.storeFor('users/x/pos'), lib.storeFor('users'), lib.storeFor('users/x/gm')].filter((s, i, list) => list.findIndex((o) => o.db === s.db && o.col === s.col) === i);
  const documents = new Map();
  for (const s of stores) {
    let rows;
    try { rows = await all(async (q) => (await lib.databases().listDocuments(s.db, s.col, [...q, Query.select(['$id', '$createdAt', '$updatedAt', 'path', 'docId', 'ownerUid', 'email', 'createdAt', 'updatedAt'])])).documents, 500); }
    catch (error) { if (!gone(error) || s.db !== lib.GM_DATABASE_ID) throw error; log('There is no Guest Manager database: nothing to copy from it.'); continue; }
    for (const row of rows) {
      if (row.path.includes('/__large_documents__/')) continue; // pieces: read together with their document
      const key = JSON.stringify([row.path, row.docId]), known = documents.get(key);
      if (!known) documents.set(key, { ...row, from: s });
      else if (known.from === s) problem('stored twice in Appwrite, the one the apps open is used: ' + key);
    }
  }
  const files = await all(async (q) => (await storage.listFiles(BUCKET, q)).files);
  const admins = {};
  for (const name of Object.keys(ADMIN_FIELDS)) admins[name] = await all(async (q) => (await lib.databases().listDocuments(ADMIN_DB, name, q)).documents);
  if (!users.length || !documents.size) throw new Error('Appwrite shows no accounts or no documents. Is this the right project, and may the key read them? Nothing was changed.');

  if (apply) {
    await pool.query(SCHEMA);
    if (!(await marked('start')).size) {
      const used = (await pool.query('select (select count(*) from documents) + (select count(*) from accounts.users) + (select count(*) from images) as n')).rows[0].n;
      if (Number(used)) throw new Error('This database already holds data that did not come from Appwrite. Use an empty database. Nothing was changed.');
      await mark('start', 'start', { stamp: new Date().toISOString() });
    }
  }

  // ---- accounts
  const google = new Map();
  for (const i of identities) {
    if (i.provider !== 'google') { count('sign-in links of other providers (not copied)'); continue; }
    if (google.has(i.userId)) problem('account ' + i.userId + ' has two Google accounts, only the first is linked');
    else google.set(i.userId, i.providerUid);
  }
  const accounts = new Set();
  for (const u of users) {
    count('accounts');
    const address = String(u.email || '').trim().toLowerCase(), subject = google.get(u.$id);
    if (!address) { problem('account ' + u.$id + ' has no e-mail address: not copied'); continue; }
    if (subject) count('accounts that use Google');
    if (u.password && !/^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/.test(u.password)) problem('account ' + u.$id + ' has a password in another form (' + (u.hash || 'unknown') + '): it must be reset');
    if (!u.password && !subject) count('accounts without a password and without Google (need "reset password")');
    accounts.add(u.$id);
    if (!apply) continue;
    try {
      await pool.query('insert into accounts.users (id, email, name, password_hash, active, created_at, last_sign_in_at) values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do update set email = excluded.email, name = excluded.name, password_hash = excluded.password_hash, active = excluded.active, last_sign_in_at = greatest(accounts.users.last_sign_in_at, excluded.last_sign_in_at)',
        [u.$id, address, u.name || '', u.password || null, u.status !== false, iso(u.registration, u.$createdAt), iso(u.accessedAt)]);
      if (subject) await pool.query('insert into accounts.google (subject, user_id) values ($1, $2) on conflict (user_id) do update set subject = excluded.subject', [subject, u.$id]);
      else await pool.query('delete from accounts.google where user_id = $1', [u.$id]);
      await mark('account', u.$id);
    } catch (error) { if (error.code !== '23505') throw error; problem('account ' + u.$id + ': its e-mail address or Google account belongs to another account here'); }
  }
  for (const id of (await marked('account')).keys()) {
    if (accounts.has(id) || !(await ask(() => lib.users().get(id)).then(() => false, (e) => { if (gone(e)) return true; throw e; }))) continue;
    await pool.query('delete from accounts.users where id = $1', [id]); await unmark('account', id); count('accounts deleted in Appwrite since the last run');
  }

  // ---- pictures
  const pictures = await marked('picture'), names = new Map([...pictures].map(([id, r]) => [id, r.target]));
  await each(files, async (f) => {
    count('pictures'); count('picture bytes', Number(f.sizeOriginal) || 0);
    if (names.has(f.$id)) return;
    const [, owner, kind] = /^(.+)__(\w+)\.\w+$/.exec(f.name || '') || [];
    if (!owner) { problem('picture ' + f.$id + ' has no owner in its name: not copied'); return; }
    names.set(f.$id, ''); // looking only: it is there
    if (!apply) return;
    const bytes = Buffer.from(await ask(() => storage.getFileView(BUCKET, f.$id)));
    let added = null, why = null;
    for (const type of ['jpg', 'png', 'webp']) { try { added = await store.images.add(owner, kind, type, bytes); break; } catch (error) { if (!error.statusCode) throw error; if (!why || error.statusCode !== 400) why = error; } } // the content decides, not the name
    if (!added) { names.delete(f.$id); problem('picture ' + f.$id + ': ' + why.message); return; }
    names.set(f.$id, added.id);
    await mark('picture', f.$id, { target: added.id });
  });

  // ---- documents
  const before = await marked('document'), changedHere = new Set();
  const rewrite = (data) => { // links to pictures in Appwrite become links to our own
    let links = 0;
    const text = JSON.stringify(data).replace(PICTURE_LINK, (link, bucket, id) => {
      links++;
      if (bucket !== BUCKET || !names.has(id)) { count('links to pictures that do not exist any more (left as they are)'); return link; }
      return apply ? new URL('/images/' + names.get(id), site).href : link;
    });
    return { data: JSON.parse(text), links };
  };
  await each(documents, async ([key, row]) => {
    count('documents');
    const { path, docId } = row, was = before.get(key), id = business(path, docId);
    if (id) count('businesses');
    const listed = iso(row.updatedAt, row.$updatedAt);
    if (was) {
      const here = await store.head(path, docId);
      if (here.stamp !== was.stamp) { changedHere.add(key); problem('changed on our server after it was copied, left alone: ' + key); return; }
      if (was.stamp === listed && (!was.site || was.site === site)) { count('documents that were up to date'); return; }
    }
    try {
      // getDocument: what the apps see, also from the older copy when the newest cannot be read. Rows with another id are only found by listing.
      const doc = await ask(() => lib.getDocument(path, docId)) || await ask(async () => lib.hydratedRowToDoc(await lib.databases().getDocument(row.from.db, row.from.col, row.$id), row.from));
      const { data, links } = rewrite(doc.data), sums = id ? salesOf(data) : {};
      if (id) { count('sales', sums.sales); count('sales total', sums.total); }
      if (!apply) return;
      const stamp = iso(doc.stamp, listed);
      await store.save(path, docId, data, { now: stamp, created: iso(row.createdAt, row.$createdAt, stamp), ownerUid: row.ownerUid || null, email: row.email || null });
      // only a document that came out the same counts as copied; any other is copied again the next time
      if (!isDeepStrictEqual(json((await store.get(path, docId)).data), json(storable(data)))) { problem('not the same after copying: ' + key); return; }
      await mark('document', key, { stamp, site: links ? site : null, ...sums });
      count('documents copied');
    } catch (error) {
      if (gone(error) && !was) { count('documents deleted in Appwrite meanwhile, or with missing pieces'); problem('not found when it was read: ' + key); return; }
      problem('could not be copied: ' + key + ' (' + String(error.message).slice(0, 200) + ')');
    }
  });
  for (const [key, was] of before) {
    const [path, docId] = JSON.parse(key);
    if (documents.has(key) || await ask(() => lib.getDocument(path, docId))) continue;
    if ((await store.head(path, docId)).stamp !== was.stamp) { changedHere.add(key); problem('deleted in Appwrite, but changed on our server after it was copied, left alone: ' + key); continue; }
    await store.remove(path, docId); await unmark('document', key); count('documents deleted in Appwrite since the last run');
  }

  // ---- administrators and the audit log
  for (const [name, fields] of Object.entries(ADMIN_FIELDS)) for (const row of admins[name]) {
    count(name === 'admins' ? 'administrators' : 'audit log lines');
    if (!apply) continue;
    const data = Object.fromEntries(fields.filter((f) => row[f] !== undefined && row[f] !== null && row[f] !== '').map((f) => [f, row[f]]));
    try { await store.adminDb.createDocument('', name, row.$id, data); } catch (error) {
      if (error.code !== 409) { problem(name + ' ' + row.$id + ': ' + error.message); continue; }
      if (name !== 'admins') continue; // a line of the log never changes
      await store.adminDb.updateDocument('', name, row.$id, { lockedUntil: null, ...data }).catch(() => problem('administrator ' + row.$id + ': the e-mail address belongs to another one here'));
    }
  }

  // ---- PostgreSQL itself says what it has now
  if (apply) {
    const here = new Set((await pool.query('select path, doc_id from documents')).rows.map((r) => JSON.stringify([r.path, r.doc_id])));
    const sums = new Map((await pool.query('select account_id, count(*)::int as n, sum(total) as total from pos.sales group by account_id')).rows.map((r) => [r.account_id, r]));
    for (const [key, was] of await marked('document')) {
      if (changedHere.has(key)) continue;
      if (!here.has(key)) { problem('missing on our server: ' + key); continue; }
      const id = business(...JSON.parse(key)), now = sums.get(id) || { n: 0, total: 0 };
      if (!id) continue;
      count('businesses whose sales were compared');
      if (was.sales !== now.n || Math.abs(Number(was.total) - Number(now.total)) > 0.01) problem('the sales do not add up: ' + key + ' has ' + was.sales + ' in Appwrite and ' + now.n + ' here');
    }
  }
  return { report, problems };
}

module.exports = { importAll, salesOf, PICTURE_LINK };

async function main() {
  const lib = require('../../netlify/lib/appwrite'), wanted = process.argv.slice(2);
  if (wanted.some((a) => a !== '--apply')) throw new Error('Only --apply is known.');
  let apply = null;
  if (wanted.length) {
    if (!process.env.DATABASE_URL || !process.env.STATE_DIRECTORY) throw new Error('DATABASE_URL and STATE_DIRECTORY (the folder of the pictures) are needed.');
    if (process.env.SCHEDULED_JOBS === 'on') throw new Error('SCHEDULED_JOBS is on, so customers already work on this server. Copying would bring back old data. Nothing was changed.');
    // its own stand-in for lib: lib itself must keep reading from Appwrite
    apply = { site: require('../../netlify/lib/security').siteUrl(), ...await require('./pg-store.cjs').start({ ADMIN_EMAIL: lib.ADMIN_EMAIL, useStore() {} }, process.env.DATABASE_URL) };
  }
  const started = Date.now(), { report, problems } = await importAll(lib, apply);
  console.log('\n' + (apply ? 'Copied from Appwrite' : 'In Appwrite (nothing was written)'));
  for (const [name, n] of Object.entries(report)) console.log('  ' + name + ': ' + n.toLocaleString('en-US', { maximumFractionDigits: 2 }));
  console.log('  time: ' + Math.round((Date.now() - started) / 1000) + ' seconds\n' + (problems.length ? problems.length + ' problem(s), listed above.' : 'No problems.'));
  return problems.length ? 1 : 0;
}
if (require.main === module) main().then((code) => process.exit(code), (error) => { console.error('STOPPED  ' + error.message); process.exit(1); });
