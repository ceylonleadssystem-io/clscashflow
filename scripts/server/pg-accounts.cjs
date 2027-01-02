'use strict';
// Sign-in and accounts in PostgreSQL, instead of Appwrite's. Used together with pg-store.cjs, when DATABASE_URL is set.
//   accounts.users    one row per person who can sign in. The password is kept as an argon2id hash in the standard text form, which is also how
//                     Appwrite exports it, so moved users keep their password.
//   accounts.tokens   everything that proves who somebody is, as a SHA-256 hash: the database never holds a usable token.
//                       session   the browser's cookie, 1 year (as with Appwrite: a till stays signed in)
//                       access    sent with every request to the functions, 15 minutes, ends together with its session
//                       handoff   opens another POS address or the admin portal, works once
//                       recovery  the link in the "reset password" e-mail, 1 hour, works once
//   accounts.google   which Google account opens which user (Google's own number for it, as its e-mail address can change)
// handler() answers the browser at /.netlify/functions/account (assets/account-client.js); `users` has the parts of Appwrite's Users API that
// netlify/functions use. Tokens are looked up in the database, so signing out, resetting a password or deleting a user works at once.
const crypto = require('node:crypto');
const { promisify } = require('node:util');
const { guard, reply, rateLimited, clientIp, validEmail, allowedOrigins, siteOrigin, siteUrl } = require('../../netlify/lib/security');
const log = require('../../netlify/lib/log').createLogger('account');

const argon2 = promisify(crypto.argon2);
const COST = { m: 65536, t: 3, p: 1 }; // 64 MB per sign-in
const SESSION_SECONDS = 365 * 86400, ACCESS_SECONDS = 15 * 60, RECOVERY_SECONDS = 3600;
const COOKIE = '__Host-cls-session'; // __Host-: only this exact address, only over https
const GOOGLE_COOKIE = '__Host-cls-google', GOOGLE_SECONDS = 600; // the browser that went to Google, until it is back
const ACCOUNT_PATH = '/.netlify/functions/account'; // Google sends people back here: registered in the Google Cloud console for every address of the site
const MIN_PASSWORD = 8, MAX_PASSWORD = 256;

const SCHEMA = ['create schema if not exists accounts',
  "create table if not exists accounts.users (id text primary key, email text not null unique check (email = lower(email)), name text not null default '', password_hash text, active boolean not null default true, created_at timestamptz not null default now(), last_sign_in_at timestamptz)",
  'create table if not exists accounts.tokens (hash text primary key, kind text not null, user_id text not null references accounts.users on delete cascade, session text references accounts.tokens on delete cascade, expires_at timestamptz not null)',
  'create table if not exists accounts.google (subject text primary key, user_id text not null unique references accounts.users on delete cascade)',
  'create index if not exists tokens_user on accounts.tokens (user_id)', 'create index if not exists tokens_session on accounts.tokens (session)', 'create index if not exists tokens_expiry on accounts.tokens (expires_at)'];

const problem = (code, message) => Object.assign(new Error(message), { code, expected: true });
const sha = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
const email = (value) => String(value == null ? '' : value).trim().toLowerCase();
const readCookie = (event, name) => (String((event.headers || {}).cookie || '').split(/; */).find((c) => c.startsWith(name + '=')) || '').slice(name.length + 1);
const setCookie = (name, value, seconds) => `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${value ? seconds : 0}`;
const b64 = (buffer) => buffer.toString('base64').replace(/=+$/, '');

// ---- passwords: $argon2id$v=19$m=65536,t=3,p=1$salt$hash
const derive = (password, salt, cost, length) => argon2('argon2id', { message: Buffer.from(password, 'utf8'), nonce: salt, parallelism: cost.p, tagLength: length, memory: cost.m, passes: cost.t });
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  return `$argon2id$v=19$m=${COST.m},t=${COST.t},p=${COST.p}$${b64(salt)}$${b64(await derive(password, salt, COST, 32))}`;
}
async function passwordMatches(password, stored) {
  const m = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(stored || '');
  if (!m) return false;
  const expected = Buffer.from(m[5], 'base64');
  return crypto.timingSafeEqual(await derive(password, Buffer.from(m[4], 'base64'), { m: +m[1], t: +m[2], p: +m[3] }, expected.length), expected);
}
const sameCost = (stored) => stored.startsWith(`$argon2id$v=19$m=${COST.m},t=${COST.t},p=${COST.p}$`);
function checkPassword(password) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD) throw problem(400, 'The password must have at least 8 characters.');
  if (password.length > MAX_PASSWORD) throw problem(400, 'The password is too long.');
  return password;
}

function createAccounts(pool, { adminEmail, sendMail = sendRecoveryMail, google = { id: process.env.GOOGLE_SIGNIN_CLIENT_ID, secret: process.env.GOOGLE_SIGNIN_CLIENT_SECRET } } = {}) {
  const one = async (sql, values) => (await pool.query(sql, values)).rows[0];
  const nobody = hashPassword(crypto.randomUUID()); // compared with when the address is unknown, so the answer takes as long as for a known one
  nobody.catch(() => {});

  async function issue(kind, userId, seconds, session) {
    const secret = crypto.randomBytes(32).toString('hex');
    await pool.query('insert into accounts.tokens (hash, kind, user_id, session, expires_at) values ($1, $2, $3, $4, now() + make_interval(secs => $5))', [sha(secret), kind, userId, session || null, seconds]);
    return secret;
  }
  const holder = (kind, secret) => one('select u.*, t.hash as token from accounts.tokens t join accounts.users u on u.id = t.user_id where t.hash = $1 and t.kind = $2 and t.expires_at > now() and u.active', [sha(secret), kind]);
  const asAppwrite = (u) => ({ $id: u.id, email: u.email, name: u.name, prefs: {}, emailVerification: false, status: u.active, $createdAt: u.created_at.toISOString(), accessedAt: u.last_sign_in_at ? u.last_sign_in_at.toISOString() : '' });

  async function createUser(id, address, password, name) {
    address = email(address);
    if (!validEmail(address)) throw problem(400, 'Enter a valid e-mail address.');
    const hash = password == null ? null : await hashPassword(checkPassword(password));
    const user = await one('insert into accounts.users (id, email, name, password_hash) values ($1, $2, $3, $4) on conflict do nothing returning *', [id, address, String(name || '').trim().slice(0, 128), hash]);
    if (!user) throw problem(409, 'An account with this e-mail address already exists.');
    return asAppwrite(user);
  }

  const users = {
    create(id, address, phone, password, name) { return typeof id === 'object' ? createUser(id.userId, id.email, id.password, id.name) : createUser(id, address, password, name); },
    // everybody, newest first; the paging queries of Appwrite are not needed here
    async list(_queries, search) { const rows = (await pool.query("select * from accounts.users where $1 = '' or strpos(email, $1) > 0 order by created_at desc", [email(search)])).rows; return { total: rows.length, users: rows.map(asAppwrite) }; },
    async updatePassword(id, password) { const hash = await hashPassword(checkPassword(password)), u = await one('update accounts.users set password_hash = $2 where id = $1 returning *', [id, hash]); if (!u) throw problem(404, 'The account was not found.'); return asAppwrite(u); },
    async deleteSessions(id) { await pool.query('delete from accounts.tokens where user_id = $1', [id]); return {}; }, // every way in, also links not used yet
    async updateName(id, name) { const u = await one('update accounts.users set name = $2 where id = $1 returning *', [id, String(name || '').trim().slice(0, 128)]); if (!u) throw problem(404, 'The account was not found.'); return asAppwrite(u); },
    async createToken(id, _length, seconds) { return { userId: id, secret: await issue('handoff', id, seconds || 900) }; },
    async delete(id) { if (!(await one('delete from accounts.users where id = $1 returning id', [id]))) throw problem(404, 'The account was not found.'); }
  };

  async function startSession(userId, oldCookie) {
    if (oldCookie) await pool.query('delete from accounts.tokens where hash = $1', [sha(oldCookie)]);
    await pool.query('update accounts.users set last_sign_in_at = now() where id = $1', [userId]);
    return issue('session', userId, SESSION_SECONDS);
  }

  // ---- Google: the browser goes to Google (action "google") and comes back with a code (googleReturn), which the server exchanges for who it is.
  // Everything that ties the two together is made from one secret in a cookie, so a code works only in the browser that asked for it.
  const googleReady = () => !!(google.id && google.secret);
  const part = (secret, use) => sha(use + ':' + secret);
  async function googlePerson(code, secret, origin) {
    const res = await (google.fetch || fetch)('https://oauth2.googleapis.com/token', { method: 'POST', signal: AbortSignal.timeout(10000), headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: google.id, client_secret: google.secret, redirect_uri: origin + ACCOUNT_PATH, code_verifier: part(secret, 'verifier') }).toString() });
    const answer = await res.json().catch(() => ({}));
    if (!res.ok || !answer.id_token) throw new Error('Google refused the code: ' + res.status + ' ' + String(answer.error || '').slice(0, 60));
    // it comes straight from Google over https, so its signature needs no check (OpenID Connect Core 3.1.3.7)
    const who = JSON.parse(Buffer.from(String(answer.id_token).split('.')[1] || '', 'base64url').toString());
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(who.iss) || who.aud !== google.id || !(who.exp * 1000 > Date.now()) || who.nonce !== part(secret, 'nonce') || !who.sub) throw new Error('Google answered for something else');
    return who;
  }
  // The user of this Google account; a new one is made when the address is unknown. Returns { user } or { problem }: a word account-client.js explains.
  async function googleUser(who) {
    const address = email(who.email), subject = String(who.sub);
    if (who.email_verified !== true || !validEmail(address) || address === adminEmail) return { problem: 'refused' };
    let user = await one('select u.* from accounts.google g join accounts.users u on u.id = g.user_id where g.subject = $1', [subject]);
    if (!user) {
      user = await one('select * from accounts.users where email = $1', [address]);
      // Addresses are not checked at sign-up. Whoever set this password may be somebody else, and would keep a way in to what the owner does here.
      if (user && user.password_hash) return { problem: 'password' };
      const id = user ? user.id : (await createUser(crypto.randomBytes(10).toString('hex'), address, null, who.name)).$id;
      if (!(await one('insert into accounts.google (subject, user_id) values ($1, $2) on conflict do nothing returning user_id', [subject, id]))) return { problem: 'refused' }; // another Google account opens this one
      user = await one('select * from accounts.users where id = $1', [id]);
    }
    return user.active ? { user } : { problem: 'refused' };
  }
  async function googleReturn(event) {
    const query = event.queryStringParameters || {}, [secret, page] = readCookie(event, GOOGLE_COOKIE).split('.'), cookies = [setCookie(GOOGLE_COOKIE, '')];
    let back; try { back = new URL(Buffer.from(page || '', 'base64url').toString()); } catch (_) { /* no cookie */ }
    if (!secret || !back || !allowedOrigins().has(back.origin)) { back = new URL('/cashflow/signin.html', siteUrl()); query.error = query.error || 'no-cookie'; }
    let problemWord = query.error ? (query.error === 'access_denied' ? 'cancelled' : 'failed') : '';
    try {
      if (!problemWord && (!query.code || query.state !== part(secret, 'state') || rateLimited('account:google:' + clientIp(event), 100, 900000))) problemWord = 'failed';
      if (!problemWord) {
        const found = await googleUser(await googlePerson(query.code, secret, back.origin));
        if (found.user) cookies.push(setCookie(COOKIE, await startSession(found.user.id, readCookie(event, COOKIE)), SESSION_SECONDS));
        else problemWord = found.problem;
      }
    } catch (error) { log.error('google sign-in failed', error); problemWord = 'failed'; }
    if (problemWord) { back.searchParams.set('google', problemWord); log.warn('refused', { action: 'google', problem: problemWord }); } else log.info('done', { action: 'google' });
    return { statusCode: 302, headers: { Location: back.href, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' }, multiValueHeaders: { 'Set-Cookie': cookies }, body: '' };
  }

  // Always the same answer, so nobody can find out which addresses have an account. The mail is sent afterwards for the same reason.
  async function recover(address, page) {
    const user = await one('select * from accounts.users where email = $1 and active', [email(address)]);
    if (!user) return;
    await pool.query("delete from accounts.tokens where user_id = $1 and kind = 'recovery'", [user.id]); // only the newest link works
    const link = page + '?userId=' + encodeURIComponent(user.id) + '&secret=' + await issue('recovery', user.id, RECOVERY_SECONDS);
    Promise.resolve(sendMail(user.email, link)).catch((error) => log.error('the recovery mail could not be sent', error, { uid: user.id }));
  }
  const recoveryPage = (origin) => (allowedOrigins().has(origin) ? origin : siteOrigin(siteUrl())) + '/cashflow/reset-password.html';

  const actions = {
    async create(body, ctx) {
      // the administrator's account is only ever made by admin-signin: whoever has this address is an administrator
      if (email(body.email) === adminEmail) throw problem(409, 'An account with this e-mail address already exists.');
      ctx.limit('create:' + ctx.ip, 20, 3600000);
      return { user: await createUser(crypto.randomBytes(10).toString('hex'), body.email, checkPassword(body.password), body.name) }; // the id is never the browser's choice: it opens the data of that id
    },
    async signIn(body, ctx) {
      const address = email(body.email), password = String(body.password == null ? '' : body.password).slice(0, MAX_PASSWORD + 1);
      ctx.limit('in:' + ctx.ip, 100, 900000); ctx.limit('in:' + ctx.ip + ':' + address, 20, 900000); ctx.limit('in:' + address, 200, 3600000);
      const user = await one('select * from accounts.users where email = $1', [address]);
      const right = await passwordMatches(password, (user && user.password_hash) || await nobody);
      if (!user || !user.password_hash || !right || !user.active) throw problem(401, 'Incorrect email or password.');
      if (!sameCost(user.password_hash)) await pool.query('update accounts.users set password_hash = $2 where id = $1 and password_hash = $3', [user.id, await hashPassword(password), user.password_hash]);
      ctx.cookies.push(setCookie(COOKIE, await startSession(user.id, ctx.session), SESSION_SECONDS));
      return { user: asAppwrite(user) };
    },
    async options() { return { google: googleReady() }; },
    async google(body, ctx) {
      if (!googleReady()) throw problem(503, 'Google sign-in is not available. Please use your email and password.');
      ctx.limit('google-start:' + ctx.ip, 100, 900000);
      let back; try { back = new URL(String(body.back || '')); } catch (_) { /* refused below */ }
      if (!ctx.origin || !back || back.origin !== ctx.origin || back.href.length > 1500) throw problem(400, 'The request could not be read.');
      back.hash = ''; back.searchParams.delete('google');
      const secret = crypto.randomBytes(32).toString('hex');
      ctx.cookies.push(setCookie(GOOGLE_COOKIE, secret + '.' + Buffer.from(back.href).toString('base64url'), GOOGLE_SECONDS));
      return { url: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({ client_id: google.id, redirect_uri: back.origin + ACCOUNT_PATH, response_type: 'code', scope: 'openid email profile', state: part(secret, 'state'), nonce: part(secret, 'nonce'), code_challenge: crypto.createHash('sha256').update(part(secret, 'verifier')).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' }) };
    },
    async redeem(body, ctx) {
      ctx.limit('redeem:' + ctx.ip, 60, 900000);
      const used = await one("delete from accounts.tokens t using accounts.users u where t.hash = $1 and t.kind = 'handoff' and t.user_id = $2 and t.expires_at > now() and u.id = t.user_id and u.active returning u.*", [sha(body.secret), String(body.userId || '')]);
      if (!used) throw problem(401, 'This link has expired.');
      ctx.cookies.push(setCookie(COOKIE, await startSession(used.id, ctx.session), SESSION_SECONDS));
      return { user: asAppwrite(used) };
    },
    async get(_body, ctx) { return { user: asAppwrite(await ctx.user()) }; },
    async token(_body, ctx) { const user = await ctx.user(); return { jwt: await issue('access', user.id, ACCESS_SECONDS, user.token) }; },
    async name(body, ctx) { return { user: await users.updateName((await ctx.user()).id, body.name) }; },
    async signOut(_body, ctx) { if (ctx.session) await pool.query("delete from accounts.tokens where hash = $1 and kind = 'session'", [sha(ctx.session)]); ctx.cookies.push(setCookie(COOKIE, '')); return {}; },
    async recover(body, ctx) {
      ctx.limit('recover:' + ctx.ip, 10, 3600000); ctx.limit('recover:' + email(body.email), 5, 3600000);
      if (sendMail === sendRecoveryMail && !(process.env.SMTP_USER && process.env.SMTP_PASS)) throw problem(503, 'E-mail is not set up on this server yet.');
      await recover(body.email, recoveryPage(ctx.origin));
      return {};
    },
    async reset(body, ctx) {
      ctx.limit('reset:' + ctx.ip, 20, 3600000);
      const hash = await hashPassword(checkPassword(body.password));
      // the link is used up and the password changed in one step; everybody signed in to this account is signed out
      const done = await one("with used as (delete from accounts.tokens where hash = $1 and kind = 'recovery' and user_id = $2 and expires_at > now() returning user_id) update accounts.users set password_hash = $3 where id = (select user_id from used) and active returning id", [sha(body.secret), String(body.userId || ''), hash]);
      if (!done) throw problem(401, 'Invalid or expired reset link. Request a fresh reset email.');
      await pool.query('delete from accounts.tokens where user_id = $1', [done.id]);
      return {};
    }
  };

  async function handler(event) {
    if (event.httpMethod === 'GET' && (event.queryStringParameters || {}).state) return googleReturn(event); // before guard: the browser comes from Google's address
    const blocked = guard(event, { name: 'account', limit: 3000, windowMs: 600000, maxBody: 5000 }); // every till of a shop shares one address
    if (blocked) return blocked;
    const h = event.headers || {}, ctx = {
      ip: clientIp(event), origin: siteOrigin(h.origin), cookies: [],
      session: readCookie(event, COOKIE),
      limit(key, max, ms) { const wait = rateLimited('account:' + key, max, ms); if (wait) throw problem(429, 'Too many attempts. Please wait ' + Math.ceil(wait / 60) + ' minutes and try again.'); },
      async user() { const user = ctx.session && await holder('session', ctx.session); if (!user) throw problem(401, 'Please sign in.'); return user; }
    };
    let action = '';
    try {
      let body; try { body = JSON.parse(event.body || '{}'); } catch (_) { throw problem(400, 'The request could not be read.'); }
      if (!body || typeof body !== 'object') throw problem(400, 'The request could not be read.');
      if (!Object.prototype.hasOwnProperty.call(actions, body.action)) throw problem(400, 'Unknown action.');
      action = body.action;
      const out = await actions[action](body, ctx);
      const extra = ctx.cookies.length ? { 'Set-Cookie': ctx.cookies[0] } : {};
      if (action !== 'get' && action !== 'token' && action !== 'options') log.info('done', { action });
      return reply(event, 200, { ok: true, ...out }, extra);
    } catch (error) {
      if (!error.expected) { log.error('account action failed', error, { action }); return reply(event, 500, { ok: false, error: 'Something went wrong. Please try again.' }); }
      if (action !== 'get') log.warn('refused', { action, status: error.code });
      return reply(event, error.code, { ok: false, error: error.message });
    }
  }

  return {
    handler, users,
    migrate: (client) => client.query(SCHEMA.join(';\n')),
    async cleanUp() { await pool.query('delete from accounts.tokens where expires_at < now()'); },
    async userOf(token) { const user = await holder('access', token); return user ? { id: user.id, email: user.email, name: user.name } : null; },
    sendRecovery: (address) => recover(address, recoveryPage(''))
  };
}

async function sendRecoveryMail(to, link) {
  const port = Number(process.env.SMTP_PORT || 465);
  const transport = require('nodemailer').createTransport({ host: process.env.SMTP_HOST || 'smtp.hostinger.com', port, secure: String(process.env.SMTP_SECURE || '').toLowerCase() === 'true' || port === 465, auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } });
  await transport.sendMail({
    from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject: 'Reset your Ceylonry Labs password',
    text: `Someone asked to reset the password of your Ceylonry Labs account.\n\nSet a new password here (the link works once, for one hour):\n${link}\n\nIf this was not you, ignore this e-mail. Your password stays the same.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:560px;color:#171512"><h2>Reset your password</h2><p>Someone asked to reset the password of your Ceylonry Labs account.</p><p><a href="${link.replace(/&/g, '&amp;')}" style="background:#171512;color:#fff;text-decoration:none;padding:12px 18px;border-radius:6px;font-weight:bold">Set a new password</a></p><p>The link works once, for one hour. If this was not you, ignore this e-mail. Your password stays the same.</p></div>`
  });
}

module.exports = { createAccounts, hashPassword, passwordMatches, COOKIE };
