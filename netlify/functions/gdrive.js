'use strict';
// Google Drive storage for vehicle photos (Automobile). The business owner connects their own Google Drive once; every
// device signed in to that business then saves photos there in full quality. The OAuth client secret and the owner's
// refresh token stay on the server (the token is stored encrypted, in a row no client can read).
// Scope drive.file: only files this app created are visible to it. Setup: docs/setup/google-drive.md
const crypto = require('crypto');
const lib = require('../lib/appwrite');
const security = require('../lib/security');
const log = require('../lib/log').createLogger('gdrive');

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const API = 'https://www.googleapis.com/drive/v3';
const FOLDER = 'application/vnd.google-apps.folder';
const ROOT_FOLDER = 'CeylonryLabs Vehicle Photos';
const STORE = 'privateGdrive';
const SECTIONS = { front: 'Front', left: 'Left', right: 'Right', tail: 'Tail', other: 'Other' };
const MAX_BYTES = 50 * 1024 * 1024;

// replaced in tests
const deps = {
  fetch: function() { return fetch.apply(null, arguments); },
  user: lib.getUserFromEvent,
  get: lib.getDocument,
  put: lib.upsertDocument,
  remove: lib.deleteDocument
};

const clientId = function() { return process.env.GOOGLE_CLIENT_ID || ''; };
const clientSecret = function() { return process.env.GOOGLE_CLIENT_SECRET || ''; };
const fail = function(status, message) { return Object.assign(new Error(message), { statusCode: status }); };
const key = function() { return crypto.createHash('sha256').update('gdrive' + clientSecret()).digest(); };
const hmac = function(text) { return crypto.createHmac('sha256', key()).update(text).digest('base64url'); };
const rowId = function(uid) { return hmac('row ' + uid).slice(0, 36); };

// the token is bound to the business it was issued for (uid as additional data), so a copied row is useless elsewhere
function seal(text, uid) {
  const iv = crypto.randomBytes(12), c = crypto.createCipheriv('aes-256-gcm', key(), iv).setAAD(Buffer.from(uid));
  const body = Buffer.concat([c.update(text, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}
function open(box, uid) {
  const raw = Buffer.from(box, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', key(), raw.subarray(0, 12)).setAAD(Buffer.from(uid)).setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

function makeState(uid) {
  const payload = Buffer.from(JSON.stringify({ u: uid, e: Date.now() + 15 * 60000 })).toString('base64url');
  return 'gdrive.' + payload + '.' + hmac(payload);
}
// only the business that started the sign-in can finish it
function checkState(state, uid) {
  const parts = String(state || '').split('.');
  const sig = Buffer.from(parts[2] || ''), want = Buffer.from(hmac(parts[1] || ''));
  if (parts.length !== 3 || sig.length !== want.length || !crypto.timingSafeEqual(sig, want)) return false;
  const data = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  return data.u === uid && data.e > Date.now();
}

// Google sends the owner back to the Automobile page that started the sign-in; only our own pages are accepted
function redirectUri(value) {
  let url; try { url = new URL(String(value || '')); } catch (_) { throw fail(400, 'Unknown return address.'); }
  if (!security.allowedOrigins().has(url.origin)) throw fail(400, 'Unknown return address.');
  return url.origin + url.pathname;
}

async function tokenRequest(params) {
  const res = await deps.fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(Object.assign({ client_id: clientId(), client_secret: clientSecret() }, params)).toString()
  });
  const json = await res.json().catch(function() { return {}; });
  if (!res.ok) throw fail(json.error === 'invalid_grant' ? 409 : 502, json.error === 'invalid_grant' ? 'Google Drive is no longer connected. Connect it again on the Vehicles page.' : 'Google sign-in failed.');
  return json;
}

async function accessToken(uid) {
  const row = await deps.get(STORE, rowId(uid));
  if (!row) throw fail(409, 'Google Drive is not connected. Connect it on the Vehicles page.');
  return (await tokenRequest({ grant_type: 'refresh_token', refresh_token: open(row.data.box, uid) })).access_token;
}

async function drive(token, url, init) {
  const res = await deps.fetch(url, Object.assign({}, init, { headers: Object.assign({ Authorization: 'Bearer ' + token }, init && init.headers) }));
  if (!res.ok) throw fail(502, 'Google Drive refused the request (' + res.status + ').');
  return res;
}

async function folder(token, name, parent) {
  const q = "name='" + name.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "' and mimeType='" + FOLDER + "' and trashed=false" + (parent ? " and '" + parent + "' in parents" : '');
  const found = await (await drive(token, API + '/files?fields=files(id)&q=' + encodeURIComponent(q))).json();
  if (found.files && found.files.length) return found.files[0].id;
  const body = JSON.stringify({ name: name, mimeType: FOLDER, parents: parent ? [parent] : undefined });
  return (await (await drive(token, API + '/files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: body })).json()).id;
}

const actions = {
  async url(user, b) {
    const params = new URLSearchParams({ client_id: clientId(), redirect_uri: redirectUri(b.redirect), response_type: 'code', scope: SCOPE, access_type: 'offline', prompt: 'consent', state: makeState(user.id) });
    return { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + params.toString() };
  },

  async connect(user, b) {
    if (!checkState(b.state, user.id)) throw fail(400, 'This Google sign-in has expired. Start again.');
    const json = await tokenRequest({ grant_type: 'authorization_code', code: String(b.code || ''), redirect_uri: redirectUri(b.redirect) });
    if (!json.refresh_token || !String(json.scope || '').includes(SCOPE)) throw fail(400, 'Google Drive access was not granted. Start again and allow it.');
    const about = await (await drive(json.access_token, API + '/about?fields=user(emailAddress)')).json();
    const email = (about.user && about.user.emailAddress) || 'Google Drive';
    await deps.put(STORE, rowId(user.id), { box: seal(json.refresh_token, user.id) }, false);
    return { email: email };
  },

  async disconnect(user) {
    const row = await deps.get(STORE, rowId(user.id));
    if (row) {
      await deps.fetch('https://oauth2.googleapis.com/revoke?token=' + encodeURIComponent(open(row.data.box, user.id)), { method: 'POST' }).catch(function() {});
      await deps.remove(STORE, rowId(user.id));
    }
    return {};
  },

  // Starts a resumable upload: the browser then sends the original file straight to Google (no size limit of ours in between).
  async upload(user, b, event) {
    const mime = String(b.mimeType || '');
    const size = Number(b.size) || 0;
    if (!/^image\/[\w.+-]+$/.test(mime)) throw fail(400, 'Choose an image file.');
    if (size <= 0 || size > MAX_BYTES) throw fail(413, 'The photo is too large (50 MB at most).');
    const registration = String(b.registration || '').replace(/[^\w \-]/g, '').trim().slice(0, 30) || 'Unregistered';
    const section = SECTIONS[b.section] || SECTIONS.other;
    const ext = (String(b.fileName || '').match(/\.(\w{2,5})$/) || [])[1] || mime.split('/')[1];
    const token = await accessToken(user.id);
    const parent = await folder(token, registration, await folder(token, ROOT_FOLDER));
    const name = section + ' - ' + registration + ' - ' + new Date().toISOString().slice(0, 19).replace(/:/g, '-') + '.' + ext;
    const res = await drive(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id', {
      method: 'POST',
      // Google allows the browser to send the file only to a session opened for its origin
      headers: { 'Content-Type': 'application/json', 'X-Upload-Content-Type': mime, 'X-Upload-Content-Length': String(size), Origin: security.siteOrigin((event.headers || {}).origin) },
      body: JSON.stringify({ name: name, parents: [parent] })
    });
    return { uploadUrl: res.headers.get('location') };
  },

  // A screen-sized copy of one photo, fetched with the owner's access so staff devices need no Google account.
  async image(user, b) {
    const id = String(b.id || '');
    if (!/^[\w-]{10,200}$/.test(id)) throw fail(400, 'Unknown photo.');
    const size = Math.min(Math.max(Number(b.size) || 400, 100), 1600);
    const token = await accessToken(user.id);
    const meta = await (await drive(token, API + '/files/' + id + '?fields=thumbnailLink')).json();
    if (!meta.thumbnailLink) throw fail(404, 'Google Drive is still preparing this photo.');
    const res = await drive(token, meta.thumbnailLink.replace(/=s\d+$/, '=s' + size));
    return { data: 'data:' + (res.headers.get('content-type') || 'image/jpeg') + ';base64,' + Buffer.from(await res.arrayBuffer()).toString('base64') };
  }
};

exports.handler = async function(event) {
  const blocked = security.guard(event, { name: 'gdrive', limit: 600, maxBody: 10000 });
  if (blocked) return blocked;
  let action = '';
  try {
    const user = await deps.user(event);
    if (!user) return security.reply(event, 401, { ok: false, error: 'Please sign in again.' });
    if (!clientId() || !clientSecret()) return security.reply(event, 503, { ok: false, error: 'Google Drive is not set up on the server yet.' });
    const b = JSON.parse(event.body || '{}');
    action = String(b.action || '').slice(0, 12);
    if (!Object.prototype.hasOwnProperty.call(actions, action)) return security.reply(event, 400, { ok: false, error: 'Unknown action.' });
    return security.reply(event, 200, Object.assign({ ok: true }, await actions[action](user, b, event)));
  } catch (error) {
    log.error('drive request failed', { action: action, error: error.message });
    return security.reply(event, error.statusCode || 500, { ok: false, error: error.statusCode ? error.message : 'Google Drive request failed.' });
  }
};
exports._deps = deps;
