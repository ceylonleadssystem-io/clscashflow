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

test('a wrong address shows 404.html, and one typed with capitals goes to the right page on the same site', () => {
  assert.match(read('scripts/server/Caddyfile'), /handle_errors 404 \{[^}]*\{[^}]*\}\s*rewrite \* \/404\.html\s*file_server/);
  const script = read('404.html').match(/<script>([\s\S]*?)<\/script>/)[1];
  const open = (pathname, search = '', hash = '') => { let to = null; new Function('location', script)({ origin: 'https://site.test', pathname, search, hash, replace: (url) => { to = url; } }); return to; };
  assert.equal(open('/Cashflow/SignIn.html', '?Next=A', '#B'), 'https://site.test/cashflow/signin.html?Next=A#B');
  assert.equal(new URL(open('//Other.test/x')).host, 'site.test');
  assert.equal(open('/nothing'), null); // stays: no endless loop
});

test('the invitation page asks for the same password length as the server', () => {
  const least = read('scripts/server/pg-accounts.cjs').match(/MIN_PASSWORD = (\d+)/)[1], page = read('cashflow/accept-invite.html');
  assert.ok(page.includes('pass.length < ' + least) && page.includes('minlength="' + least + '"') && !/at least 6/i.test(page));
});
