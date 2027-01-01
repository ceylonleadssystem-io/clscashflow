'use strict';

const crypto = require('crypto');
const zlib = require('zlib');
const { Client, Account, Databases, Users, Query, ID } = require('node-appwrite');
const { refuseChanges } = require('./closed');

const APPWRITE_ENDPOINT = process.env.APPWRITE_ENDPOINT || 'https://sgp.cloud.appwrite.io/v1';
const APPWRITE_PROJECT_ID = process.env.APPWRITE_PROJECT_ID || '6a947d6e0012c551dfde';
const DATABASE_ID = process.env.APPWRITE_DATABASE_ID || 'ceylonry';
const COLLECTION_ID = process.env.APPWRITE_COLLECTION_ID || 'app_documents';
// POS business data (users/{uid}/pos, its split "large document" pieces and posCatalogBackups) lives in its own database
// so it is separated from the other system's documents. posInvoices and everything else stay in the main database.
// APPWRITE_POS_ROUTING=off sends everything back to the main database; APPWRITE_POS_FALLBACK=off stops reading POS rows
// that have not been copied yet from the main database (turn it off once the migration is verified).
const POS_DATABASE_ID = process.env.APPWRITE_POS_DATABASE_ID || 'pos';
const POS_COLLECTION_ID = process.env.APPWRITE_POS_COLLECTION_ID || 'pos_documents';
// Guest Manager (GM) data (users/{uid}/gm and its split pieces) lives in its own database. It was never stored in the main
// database, so there is no fallback to it. The database is created by scripts/setup-gm-db.mjs; APPWRITE_GM_ROUTING=off sends GM
// data to the main database instead.
const GM_DATABASE_ID = process.env.APPWRITE_GM_DATABASE_ID || 'gm';
const GM_COLLECTION_ID = process.env.APPWRITE_GM_COLLECTION_ID || 'gm_documents';
const MAIN_STORE = { db: DATABASE_ID, col: COLLECTION_ID };
const POS_STORE = { db: POS_DATABASE_ID, col: POS_COLLECTION_ID };
const GM_STORE = { db: GM_DATABASE_ID, col: GM_COLLECTION_ID };
const isPosPath = function(path) { return /^users\/[^/]+\/(pos|posCatalogBackups)(\/|$)/.test(String(path || '')); };
const isGmPath = function(path) { return /^users\/[^/]+\/gm(\/|$)/.test(String(path || '')); };
function storeFor(path) {
  if (process.env.APPWRITE_GM_ROUTING !== 'off' && isGmPath(path)) return GM_STORE;
  return process.env.APPWRITE_POS_ROUTING !== 'off' && isPosPath(path) ? POS_STORE : MAIN_STORE;
}
// where a routed (POS) row may still be waiting from before the move; null when the path was never moved
function legacyStoreFor(path) {
  const store = storeFor(path);
  if (store === GM_STORE) return null;
  return process.env.APPWRITE_POS_FALLBACK !== 'off' && store === POS_STORE ? MAIN_STORE : null;
}
const ADMIN_EMAIL = 'devteam@ceylonrylabs.io';

function clean(value, max) {
  value = String(value == null ? '' : value).trim();
  return max && value.length > max ? value.slice(0, max) : value;
}

function headers(extra) {
  return Object.assign({
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': clean(process.env.PUBLIC_SITE_URL || 'https://ceylonrylabs.io', 500).replace(/\/$/, ''),
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  }, extra || {});
}

function serverClient() {
  if (external) throw new Error('Appwrite is not used on this server.'); // the data is in our own database: nothing may slip past it
  const key = process.env.APPWRITE_API_KEY || '';
  if (!key) { const error = new Error('Appwrite is not configured.'); error.statusCode = 500; throw error; }
  const client = new Client().setEndpoint(APPWRITE_ENDPOINT).setProject(APPWRITE_PROJECT_ID).setKey(key), call = client.call;
  client.call = async function(method) { refuseChanges(method); return call.apply(client, arguments); }; // every database, account and picture request goes through here
  return client;
}

function databases() { return external ? external.adminDb : new Databases(serverClient()); } // on our own server: the administration tables (scripts/server/pg-admin.cjs)
function users() { return external ? external.accounts.users : new Users(serverClient()); }
function documentKey(path, id) { return crypto.createHash('sha256').update(path + '\0' + id).digest('hex').slice(0, 36); }
function normalizeData(data) { return data && typeof data === 'object' && !Array.isArray(data) ? Object.assign({}, data) : {}; }
function ownerFrom(path, id, data) {
  const match = String(path || '').match(/^users\/([^/]+)/);
  return clean(data.ownerUid || data.uid || data.userUid || (path === 'users' ? id : '') || (match && match[1]) || '', 64) || null;
}
const DOCUMENT_DATA_LIMIT = 900000;
const DOCUMENT_CHUNK_SIZE = 400000;
function utf8Length(value) { return Buffer.byteLength(String(value == null ? '' : value), 'utf8'); }
function splitUtf8(value, maxBytes) {
  value = String(value == null ? '' : value);
  const pieces = [];
  let start = 0, index = 0, bytes = 0;
  while (index < value.length) {
    const codePoint = value.codePointAt(index);
    const width = codePoint > 0xffff ? 2 : 1;
    const size = utf8Length(String.fromCodePoint(codePoint));
    if (bytes && bytes + size > maxBytes) { pieces.push(value.slice(start, index)); start = index; bytes = 0; }
    bytes += size;
    index += width;
  }
  if (start < value.length || !pieces.length) pieces.push(value.slice(start));
  return pieces;
}
function storedData(value) {
  const data = typeof value === 'string' ? value : JSON.stringify(value == null ? {} : value);
  if (utf8Length(data) > 1000000) throw new Error('Stored Appwrite data exceeded the document attribute limit.');
  return data;
}
// Big documents (a business' whole POS data) are stored gzip-compressed inside the same text column: JSON shrinks 5-10x, so
// far fewer 400 KB pieces are needed and every read and write moves less data. Small documents stay readable plain JSON.
const COMPRESS_MIN = 50000;
// APPWRITE_COMPRESS=off stops compressing new saves (rows already compressed stay readable by this code)
function packData(serialized) {
  if (process.env.APPWRITE_COMPRESS === 'off' || utf8Length(serialized) < COMPRESS_MIN) return serialized;
  const packed = JSON.stringify({ __gz: zlib.gzipSync(Buffer.from(serialized, 'utf8'), { level: 6 }).toString('base64') });
  return utf8Length(packed) < utf8Length(serialized) ? packed : serialized;
}
function unpackData(value) {
  return value && typeof value === 'object' && typeof value.__gz === 'string' ? JSON.parse(zlib.gunzipSync(Buffer.from(value.__gz, 'base64')).toString('utf8')) : value;
}
function rowToDoc(row) { return { id: row.docId, data: JSON.parse(row.data || '{}') }; }
function chunkPath(path, id) { return path + '/__large_documents__/' + id; }
// Pieces of one saved version carry that version in their id and are never overwritten: a save writes a complete new set, switches the
// main row to it, and only then removes the previous set. Two saves at the same moment therefore cannot mix their pieces (which made
// the stored document unreadable), and a reader always finds the complete set its main row points to. Rows written before this
// change have no version (version = '') and keep the old ids.
function chunkId(id, index, version) { return crypto.createHash('sha256').update(id + '\0chunk\0' + index + (version ? '\0' + version : '')).digest('hex').slice(0, 36); }
async function removeChunks(path, id, from, count, store, version) {
  store = store || storeFor(path);
  await Promise.all(Array.from({ length: Number(count) || 0 }, async function(_, offset) {
    const logicalId = chunkId(id, (Number(from) || 0) + offset, version);
    try { await databases().deleteDocument(store.db, store.col, documentKey(chunkPath(path, id), logicalId)); }
    catch (error) { if (!error || error.code !== 404) throw error; }
  }));
}
async function hydratedRowToDoc(row, store, attempt) {
  store = store || storeFor(row.path);
  attempt = attempt || 0;
  const parsed = JSON.parse(row.data || '{}');
  if (!parsed.__chunkedDocument) return { id: row.docId, data: unpackData(parsed), stamp: row.updatedAt || '' };
  let pieces;
  try {
    pieces = await Promise.all(Array.from({ length: Number(parsed.chunkCount) || 0 }, async function(_, index) {
      const logicalId = chunkId(row.docId, index, parsed.chunkVersion);
      const chunk = await databases().getDocument(store.db, store.col, documentKey(chunkPath(row.path, row.docId), logicalId));
      return JSON.parse(chunk.data || '{}').chunk || '';
    }));
  } catch (error) {
    // the document was saved again while its pieces were being read (the previous set is removed after a save): read its main row again
    if (error && error.code === 404 && attempt < 3) return hydratedRowToDoc(await databases().getDocument(store.db, store.col, documentKey(row.path, row.docId)), store, attempt + 1);
    throw error;
  }
  return { id: row.docId, data: unpackData(JSON.parse(pieces.join(''))), stamp: row.updatedAt || '' };
}

// A stored document that cannot be decoded (pieces from two different saves mixed by the old in-place writes, a cut-off compressed
// text): not "missing", so it is reported, and the old copy of the row (if any) is used instead of failing every request.
const isCorrupt = function(error) { return !!error && (error instanceof SyntaxError || /^Z_/.test(String(error.code || '')) || /incorrect (data|header) check|unexpected end of file|invalid (stored block|distance|code)/i.test(String(error.message || ''))); };

async function getUserFromEvent(event) {
  const auth = String((event.headers || {}).authorization || (event.headers || {}).Authorization || '').match(/^Bearer\s+(.+)$/i);
  if (!auth) return null;
  if (external) { const own = await external.accounts.userOf(auth[1]); return own && { id: own.id, email: own.email, user_metadata: { name: own.name } }; }
  try {
    const client = new Client().setEndpoint(APPWRITE_ENDPOINT).setProject(APPWRITE_PROJECT_ID).setJWT(auth[1]);
    const user = await new Account(client).get();
    return { id: user.$id, email: user.email || '', user_metadata: { name: user.name || '' } };
  } catch (_) { return null; }
}

async function getDocument(path, id) {
  if (external) return external.get(path, id);
  const stores = [storeFor(path), legacyStoreFor(path)].filter(Boolean);
  let unreadable = null;
  for (const store of stores) {
    try { return await hydratedRowToDoc(await databases().getDocument(store.db, store.col, documentKey(path, id)), store); }
    catch (error) {
      if (error && error.code === 404) continue;
      if (isCorrupt(error) && stores.indexOf(store) < stores.length - 1) { console.error('Unreadable stored document, trying the previous copy', path, id, error.message); unreadable = unreadable || error; continue; }
      throw error;
    }
  }
  if (unreadable) throw unreadable; // there is no other copy: report the problem, never answer "no document" (a device would start a new empty workspace)
  return null;
}

// Only the row's last-write time, without reading the (possibly multi-megabyte) data: lets a device ask "did anything change?" cheaply.
async function getDocumentStamp(path, id) {
  if (external) return external.head(path, id);
  for (const store of [storeFor(path), legacyStoreFor(path)].filter(Boolean)) {
    try {
      const row = await databases().getDocument(store.db, store.col, documentKey(path, id), [Query.select(['path', 'docId', 'ownerUid', 'updatedAt'])]);
      return { exists: true, stamp: row.updatedAt || '', path: row.path, id: row.docId, ownerUid: row.ownerUid || '' };
    } catch (error) { if (!error || error.code !== 404) throw error; }
  }
  return { exists: false, stamp: '' };
}

// Write times of every document directly under a path (no data): one small request tells a device which of them changed.
async function listStamps(path, limit) {
  if (external) return external.stamps(path, Math.min(Number(limit) || 1000, 5000));
  const out = new Map();
  for (const store of [storeFor(path), legacyStoreFor(path)].filter(Boolean)) {
    const res = await databases().listDocuments(store.db, store.col, [Query.equal('path', [path]), Query.select(['docId', 'updatedAt', 'ownerUid']), Query.limit(Math.min(Number(limit) || 1000, 5000))]);
    res.documents.forEach(function(row) { if (!out.has(row.docId)) out.set(row.docId, row.updatedAt || ''); });
  }
  return out;
}

async function queryDocuments(path, options) {
  options = options || {};
  const limit = Math.min(Number(options.fetchLimit || 1000), 5000);
  // rows still waiting in the main database (before the POS move) are listed too; a row in the POS database wins
  const stores = external ? [] : [storeFor(path), legacyStoreFor(path)].filter(Boolean);
  const seen = new Set();
  let rows = external ? await external.list(path, limit) : [];
  for (const store of stores) {
    const result = await databases().listDocuments(store.db, store.col, [Query.equal('path', [path]), Query.limit(limit)]);
    // A large document whose chunk is missing (404) must not break the whole listing - skip it and log.
    const part = (await Promise.all(result.documents.filter(function(row) { return !seen.has(row.docId); }).map(function(row) {
      return hydratedRowToDoc(row, store).catch(function(error) {
        if (error && (error.code === 404 || isCorrupt(error))) { console.error('Skipping unreadable document', path, row.docId, error.message); return null; }
        throw error;
      });
    }))).filter(Boolean);
    result.documents.forEach(function(row) { seen.add(row.docId); });
    rows = rows.concat(part);
  }
  (options.filters || []).forEach(function(filter) { rows = rows.filter(function(row) { return String((row.data || {})[filter.field] ?? '') === String(filter.value ?? ''); }); });
  if (options.order) rows.sort(function(a,b){ const av=(a.data||{})[options.order]||'',bv=(b.data||{})[options.order]||''; return (av < bv ? -1 : av > bv ? 1 : 0) * (options.dir === 'asc' ? 1 : -1); });
  return options.limit ? rows.slice(0, Number(options.limit)) : rows;
}

async function upsertDocument(path, id, data, merge, known) {
  // `known` lets a caller that has just read the document hand it over instead of reading it (and its pieces) again
  const existing = merge ? (known !== undefined ? known : await getDocument(path, id)) : null;
  const next = Object.assign({}, existing ? existing.data : {}, normalizeData(data));
  Object.keys(next).forEach(function(key){ if(next[key] && next[key].__delete === true) delete next[key]; });
  const now = new Date().toISOString();
  if (external) { await external.save(path, id, next, { now, ownerUid: ownerFrom(path, id, next), email: clean(next.email, 320) || null }); return { id, data: next, stamp: now }; }
  const serialized = packData(JSON.stringify(next));
  const payload = { path, docId:id, data:serialized, ownerUid:ownerFrom(path,id,next), email:clean(next.email,320)||null, createdAt:now, updatedAt:now };
  const key = documentKey(path,id), store = storeFor(path);
  let current = null, oldChunkCount = 0;
  try {
    current = await databases().getDocument(store.db,store.col,key);
    payload.createdAt = current.createdAt || now;
  } catch (error) {
    if (!error || error.code !== 404) throw error;
  }
  let oldVersion = '';
  if (current) { try { const m = JSON.parse(current.data || '{}'); oldChunkCount = Number(m.chunkCount) || 0; oldVersion = m.chunkVersion || ''; } catch (_) {} }
  if (utf8Length(serialized) > DOCUMENT_DATA_LIMIT) {
    const pieces=splitUtf8(serialized,DOCUMENT_CHUNK_SIZE), version=crypto.randomBytes(6).toString('hex');
    await Promise.all(pieces.map(async function(piece,index){
      const logicalId=chunkId(id,index,version),chunkPayload={path:chunkPath(path,id),docId:logicalId,data:storedData({chunk:piece}),ownerUid:ownerFrom(path,id,next),email:null,createdAt:now,updatedAt:now};
      await databases().createDocument(store.db,store.col,documentKey(chunkPayload.path,logicalId),chunkPayload,[]);
    }));
    payload.data=storedData({__chunkedDocument:true,chunkCount:pieces.length,chunkVersion:version});
  }
  payload.data=storedData(payload.data);
  const saved=current?await databases().updateDocument(store.db,store.col,key,payload):await databases().createDocument(store.db,store.col,key,payload,[]);
  // the main row now points at the new set: the previous set (if the document had pieces) is no longer needed
  if(oldChunkCount)await removeChunks(path,id,0,oldChunkCount,store,oldVersion).catch(function(error){console.error('Could not remove the previous pieces',path,id,error&&error.message)});
  return {id:saved.docId,data:next,stamp:now};
}

// Removes the row (and its split pieces) from the routed store and, while a move is in progress, from the old store too
// so a deleted document cannot reappear from the fallback.
async function deleteDocument(path,id){
  if(external)return external.remove(path,id);
  for(const store of [storeFor(path),legacyStoreFor(path)].filter(Boolean)){
    try{
      const current=await databases().getDocument(store.db,store.col,documentKey(path,id));
      let chunkCount=0,version='';try{const m=JSON.parse(current.data||'{}');chunkCount=Number(m.chunkCount)||0;version=m.chunkVersion||''}catch(_){}
      await databases().deleteDocument(store.db,store.col,documentKey(path,id));
      if(chunkCount)await removeChunks(path,id,0,chunkCount,store,version);
    }catch(error){if(!error||error.code!==404)throw error;}
  }
}
function newId(prefix){return clean((prefix?prefix+'_':'')+ID.unique(),36);}
async function isAdmin(user){if(clean(user&&user.email,240).toLowerCase()===ADMIN_EMAIL)return true;const p=user&&await getDocument('users',user.id);return !!(p&&p.data&&p.data.adminAccess===true);}
function belongs(row,user){const d=row.data||{},m=String(row.path||'').match(/^users\/([^/]+)/);if(!user)return false;if(m)return m[1]===user.id; // inside an account's space only its owner (team members: see teamAccess), never whoever an entry there names
  return (row.id===user.id||d.uid===user.id||d.userUid===user.id||d.ownerUid===user.id||(!!clean(user.email,240)&&clean(d.email,240).toLowerCase()===clean(user.email,240).toLowerCase()));}
async function linkedOwnerUid(user){if(!user)return'';const profile=await getDocument('users',user.id).catch(function(){return null});return clean(profile&&profile.data&&profile.data.ownerUid,240)||user.id;}
async function canRead(row,user){if(belongs(row,user)||await isAdmin(user))return true;const ownerUid=await linkedOwnerUid(user),pathOwner=(String(row.path||'').match(/^users\/([^/]+)/)||[])[1]||'',dataOwner=clean((row.data||{}).ownerUid,240);return ownerUid!==user.id&&(ownerUid===pathOwner||ownerUid===dataOwner);}
async function canWrite(path,id,data,user,known){
  if(!user)return false;
  if(await isAdmin(user))return true;
  if(path==='subscriptionPayments'||/^users\/[^/]+\/posInvoices(\/|$)/.test(path))return false; // payment records: only our own functions write them
  // Ownership is decided from the path, the stored document and the verified
  // user - never from owner fields inside the request body, which the caller controls.
  const pathOwner=(String(path||'').match(/^users\/([^/]+)/)||[])[1]||'';
  const ownerUid=await linkedOwnerUid(user),teamAccess=ownerUid!==user.id&&ownerUid===pathOwner;
  const old=known!==undefined?known:await getDocument(path,id);
  if(old)return belongs({path,id,data:old.data},user)||teamAccess;
  if(pathOwner===user.id||teamAccess)return true;
  if(path==='users')return id===user.id; // a profile is only ever made for oneself
  // a new document with the caller's own id, only outside other accounts' spaces
  if(!pathOwner&&id===user.id)return true;
  // New top-level document: it may only be created in the caller's own name.
  const d=data||{};
  return !pathOwner&&[d.uid,d.userUid,d.ownerUid].some(function(v){return v!=null&&String(v)===user.id});
}
// An invitation is taken with the secret from its link, not with the e-mail address alone (addresses are not verified at sign-up).
async function hasTeamInvite(ownerUid,user,token){
  token=clean(token,240);if(!ownerUid||!user||!token)return false;
  const email=clean(user.email,240).toLowerCase();if(!email)return false;
  const rows=await queryDocuments('users/'+ownerUid+'/team',{fetchLimit:1000}).catch(function(){return[]});
  return rows.some(function(row){const d=row.data||{};return String(d.inviteToken||row.id)===token&&clean(d.email,240).toLowerCase()===email&&d.status==='pending'&&!(Date.parse(d.expiresAt||'')<=Date.now());});
}
// What decides whether the POS is paid for: written by our own functions (payments, the administrator portal), never by a browser.
const POS_BILLING=/^(isTestAccount$|pos(Paid|NextPaymentDue|Subscription|AccountPaused|AccountStatus|IsTest|TestAccount|Trial|Payment|LastPayment|Billing|Invoice|Autopay|Onepay|Access))/;
const TRIAL_MS=7*86400000; // as in new-account.js
// The two things a browser may still say: a new account starts its trial, and the POS reports that its own payment is due.
function billingFromBrowser(key,value,old,now){
  const first=old[key]===undefined,due=String(old.posSubscriptionStatus||'')!=='paused'; // paused: disabled by an administrator
  if(key==='isTestAccount'||key==='posPaid')return first&&value===false;
  if(key==='posTrialStart')return first;
  if(key==='posTrialEnd')return first&&Date.parse(value)<=now+TRIAL_MS+3600000; // an hour for a device clock that runs ahead
  if(key==='posSubscriptionStatus')return due&&value==='payment-required'||first&&value==='trial';
  if(key==='posAccountPaused')return due&&value===true;
  if(key==='posPaymentReminderStatus')return due&&value==='due'||first&&value==='scheduled';
  return key==='posPaymentReminderAt';
}
// Profile writes may not self-grant platform admin, attach to someone else's workspace or change what has been paid.
async function sanitizeProfileWrite(path,id,data,user){
  data=data&&typeof data==='object'?data:{};
  if(path!=='users'||!user||await isAdmin(user))return data;
  const out=Object.assign({},data),existing=await getDocument('users',id),old=existing&&existing.data||{};
  const keep=function(key){if(old[key]===undefined)delete out[key];else out[key]=old[key];};
  if('adminAccess'in out)keep('adminAccess');
  ['role','accountType','plan','currentPlan','lastPlan'].forEach(function(key){if(/^(platform_admin|admin)$/i.test(String(out[key]||'')))keep(key);});
  Object.keys(out).forEach(function(key){if(POS_BILLING.test(key)&&!billingFromBrowser(key,out[key],old,Date.now()))keep(key);});
  if('posTrialEnd'in data&&!out.posTrialEnd&&!old.posTrialEnd)out.posTrialEnd=new Date(Date.now()+TRIAL_MS).toISOString(); // asked for too much: the normal trial, not one without an end
  if(/test/i.test(String(out.customerType||'')))keep('customerType');
  const wanted=clean(out.ownerUid,240),token=out.inviteToken;delete out.inviteToken;
  if(wanted&&wanted!==id&&wanted!==clean(old.ownerUid,240)&&!await hasTeamInvite(wanted,user,token)){keep('ownerUid');keep('isTeamMember');if('role'in out)keep('role');}
  return out;
}

// Our own server keeps the documents and the accounts in PostgreSQL: it hands its store over here (scripts/server/pg-store.cjs and
// pg-accounts.cjs). Netlify never does, so there everything in this file uses Appwrite. Files are still Appwrite's.
let external = null;
function useStore(store) { external = store; }
function ownStore() { return external; }

function snap(doc){return{id:doc&&doc.id||'',exists:!!doc,data:function(){return doc?Object.assign({},doc.data):undefined}}}
function collection(path,filters,order,max){
  filters=filters||[];
  return{
    doc:function(id){id=id||newId('doc');return{id,path:path+'/'+id,collection:function(name){return collection(path+'/'+id+'/'+name)},get:async function(){return snap(await getDocument(path,id))},set:async function(data,opt){await upsertDocument(path,id,data,!!(opt&&opt.merge));return this},update:async function(data){await upsertDocument(path,id,data,true);return this},delete:async function(){await deleteDocument(path,id)}}},
    add:async function(data){var ref=this.doc();await ref.set(data);return ref},
    where:function(field,op,value){return collection(path,filters.concat([{field,op,value}]),order,max)},
    orderBy:function(field,dir){return collection(path,filters,{field,dir:dir||'asc'},max)},
    limit:function(n){return collection(path,filters,order,n)},
    get:async function(){var rows=await queryDocuments(path,{filters,order:order&&order.field,dir:order&&order.dir,limit:max,fetchLimit:Math.max(max||0,1000)}),docs=rows.map(snap);return{docs,empty:!docs.length,size:docs.length,forEach:function(fn){docs.forEach(fn)}}}
  };
}
function appwriteAdmin(){
  function firestore(){return{collection:function(name){return collection(name)},batch:function(){var jobs=[];return{set:function(ref,data,opts){jobs.push(function(){return ref.set(data,opts)})},delete:function(ref){jobs.push(function(){return ref.delete()})},commit:function(){return Promise.all(jobs.map(function(job){return job()}))}}}}}
  firestore.FieldValue={serverTimestamp:function(){return new Date().toISOString()},delete:function(){return{__delete:true}}};
  return{
    firestore,
    auth:function(){return{
      verifyIdToken:async function(token){if(external){var own=await external.accounts.userOf(token);if(!own)throw Object.assign(new Error('Please sign in again.'),{statusCode:401});return{uid:own.id,email:own.email,name:own.name}}var client=new Client().setEndpoint(APPWRITE_ENDPOINT).setProject(APPWRITE_PROJECT_ID).setJWT(token),u=await new Account(client).get();return{uid:u.$id,email:u.email||'',name:u.name||''}},
      deleteUser:async function(uid){return users().delete(uid)},
      listUsers:async function(max){
        var out=await users().list([Query.limit(Math.min(max||1000,5000))]);
        return{users:out.users.map(function(u){
          return{uid:u.$id,email:u.email||'',displayName:u.name||'',disabled:!u.status,metadata:{creationTime:u.$createdAt,lastSignInTime:u.accessedAt}};
        })};
      },
      generatePasswordResetLink:async function(email,opts){
        var url=(opts&&opts.url)||clean(process.env.PUBLIC_SITE_URL||'https://ceylonrylabs.io',500).replace(/\/$/,'')+'/cashflow/reset-password.html';
        if(external){await external.accounts.sendRecovery(email);return url;}
        var response=await fetch(APPWRITE_ENDPOINT+'/account/recovery',{method:'POST',headers:{'Content-Type':'application/json','X-Appwrite-Project':APPWRITE_PROJECT_ID},body:JSON.stringify({email:email,url:url})});
        if(!response.ok){var detail=await response.text();throw new Error(detail||'Could not send password recovery email.');}
        return url;
      }
    }}
  };
}

module.exports={ADMIN_EMAIL,APPWRITE_ENDPOINT,APPWRITE_PROJECT_ID,DATABASE_ID,COLLECTION_ID,POS_DATABASE_ID,POS_COLLECTION_ID,GM_DATABASE_ID,GM_COLLECTION_ID,isPosPath,isGmPath,storeFor,clean,headers,serverClient,databases,users,getUserFromEvent,getDocument,hydratedRowToDoc,getDocumentStamp,listStamps,queryDocuments,upsertDocument,deleteDocument,newId,isAdmin,canRead,canWrite,sanitizeProfileWrite,appwriteAdmin,useStore,ownStore};
