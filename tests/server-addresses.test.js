'use strict';
// Every address rule of the live site (netlify.toml) also exists on our own server (scripts/server/Caddyfile and live.caddy).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
const words = (text) => new Set(text.split('\n').filter((l) => !l.trim().startsWith('#')).join(' ').split(/[\s,]+/));
const site = words(read('scripts/server/Caddyfile')), live = words(read('scripts/server/live.caddy'));
const rules = read('netlify.toml').split('[[redirects]]').slice(1).map((r) => ({ from: r.match(/from = "([^"]+)"/)[1], to: r.match(/to = "([^"]+)"/)[1] }));

test('our server knows every address of the live site', () => {
  assert.ok(rules.length > 60);
  // written as a pattern in the Caddyfile
  const patterns = { '/i/:token': /i\/\[\^\/\]\+\|/, '/invoice/:token/:version': /invoice\/\[\^\/\]\+\/\[\^\/\]\+\)/, '/m/:token': /\^\/m\/\[\^\/\]\+/, '/posv2/': /\^\/posv2\/\(\.\*\)/, '/posv2/*': /\^\/posv2\/\(\.\*\)/ };
  const missing = rules.filter(({ from, to }) => {
    if (to === '/404.html' || from === '/app') return false; // source folders are not on the server; /app is a folder with its own start page
    if (from.startsWith('https://')) { const u = new URL(from); return !live.has(u.hostname) || (u.pathname !== '/' && !live.has(u.pathname)); }
    return !(patterns[from] ? patterns[from].test(read('scripts/server/Caddyfile')) : site.has(from) || live.has(from));
  }).map((r) => r.from);
  assert.deepEqual(missing, []);
});

test('the live addresses stay off until they are switched on by hand', () => {
  assert.match(read('scripts/server/Caddyfile'), /^import \/etc\/caddy\/live\*\.caddy$/m);
  assert.ok(!/live\.caddy/.test(read('scripts/server/setup.sh')));
  // only the public folders are copied, so no source folder can be opened
  const folders = read('scripts/server/deploy.sh').match(/^PUBLIC=\(([^)]+)\)/m)[1].split(' ');
  for (const r of rules.filter((x) => x.to === '/404.html')) assert.ok(!folders.includes(r.from.split('/')[1]), r.from);
});
