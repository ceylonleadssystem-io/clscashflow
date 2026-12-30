'use strict';
const test = require('node:test');
const assert = require('node:assert');

process.env.GOOGLE_CLIENT_ID = 'cid';
process.env.GOOGLE_CLIENT_SECRET = 'secret';
process.env.PUBLIC_SITE_URL = 'https://ceylonrylabs.io';
const fn = require('../netlify/functions/gdrive');

const SITE = 'https://automobile.ceylonrylabs.io';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const rows = new Map();
let uid = 'owner1';
const calls = [];
fn._deps.user = async () => ({ id: uid });
fn._deps.get = async (p, id) => rows.has(p + id) ? { data: rows.get(p + id) } : null;
fn._deps.put = async (p, id, data) => { rows.set(p + id, data); };
fn._deps.remove = async (p, id) => { rows.delete(p + id); };
const reply = (json, headers) => ({ ok: true, status: 200, json: async () => json, headers: { get: (h) => (headers || {})[h] } });
fn._deps.fetch = async (url, init) => {
  calls.push([url, init]);
  if (url.includes('/token')) return reply({ access_token: 'at', refresh_token: 'rt-secret', scope: SCOPE });
  if (url.includes('/about')) return reply({ user: { emailAddress: 'owner@example.com' } });
  if (url.includes('uploadType=resumable')) return reply({}, { location: 'https://upload.example/session' });
  return reply({ files: [{ id: 'folder1' }] });
};
const call = async (body, origin = SITE) => {
  const res = await fn.handler({ httpMethod: 'POST', headers: { origin }, body: JSON.stringify(body) });
  return { status: res.statusCode, ...JSON.parse(res.body) };
};

test('Google Drive: connect, upload, and another business cannot use it', async () => {
  const { url } = await call({ action: 'url', redirect: SITE + '/' });
  const state = new URL(url).searchParams.get('state');
  assert.ok(url.includes('scope=' + encodeURIComponent(SCOPE)));

  uid = 'intruder';
  assert.equal((await call({ action: 'connect', code: 'c', state, redirect: SITE + '/' })).status, 400);
  uid = 'owner1';
  assert.equal((await call({ action: 'connect', code: 'c', state, redirect: SITE + '/' })).email, 'owner@example.com');
  assert.ok(!JSON.stringify([...rows.values()]).includes('rt-secret'), 'the refresh token is stored encrypted');

  const up = await call({ action: 'upload', mimeType: 'image/jpeg', size: 5e6, fileName: 'a.jpg', registration: 'CAB-1234', section: 'front' });
  assert.equal(up.uploadUrl, 'https://upload.example/session');
  const session = calls.at(-1)[1];
  assert.equal(session.headers.Origin, SITE);
  assert.match(JSON.parse(session.body).name, /^Front - CAB-1234 - .*\.jpg$/);

  uid = 'intruder';
  assert.equal((await call({ action: 'upload', mimeType: 'image/jpeg', size: 1 })).status, 409);
  uid = 'owner1';
  await call({ action: 'disconnect' });
  assert.equal(rows.size, 0);
});

test('Google Drive: foreign pages and non-images are refused', async () => {
  assert.equal((await call({ action: 'url', redirect: 'https://evil.example/' })).status, 400);
  assert.equal((await call({ action: 'url', redirect: SITE + '/' }, 'https://evil.example')).status, 403);
  assert.equal((await call({ action: 'upload', mimeType: 'text/html', size: 1 })).status, 400);
});
