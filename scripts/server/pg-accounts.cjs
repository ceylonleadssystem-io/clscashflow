'use strict';
// Sign-in and accounts in PostgreSQL, instead of Appwrite's. Used together with pg-store.cjs, when DATABASE_URL is set.
//   accounts.users    one row per person who can sign in. The password is kept as an argon2id hash in the standard text form, which is also how
//                     Appwrite exports it, so moved users keep their password.
//   accounts.tokens   everything that proves who somebody is, as a SHA-256 hash: the database never holds a usable token.
//                       session   the browser's cookie, 1 year (as with Appwrite: a till stays signed in)
//                       access    sent with every request to the functions, 15 minutes, ends together with its session
//                       handoff   opens another POS address or the admin portal, works once
//                       recovery  the link in the "reset password" e-mail, 1 hour, works once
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
const MIN_PASSWORD = 8, MAX_PASSWORD = 256;

const SCHEMA = ['create schema if not exists accounts',
  "create table if not exists accounts.users (id text primary key, email text not null unique check (email = lower(email)), name text not null default '', password_hash text, active boolean not null default true, created_at timestamptz not null default now(), last_sign_in_at timestamptz)",
  'create table if not exists accounts.tokens (hash text primary key, kind text not null, user_id text not null references accounts.users on delete cascade, session text references accounts.tokens on delete cascade, expires_at timestamptz not null)',
  'create index if not exists tokens_user on accounts.tokens (user_id)', 'create index if not exists tokens_session on accounts.tokens (session)', 'create index if not exists tokens_expiry on accounts.tokens (expires_at)'];

const problem = (code, message) => Object.assign(new Error(message), { code, expected: true });
const sha = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');
const email = (value) => String(value == null ? '' : value).trim().toLowerCase();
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

function createAccounts(pool, { adminEmail, sendMail = sendRecoveryMail } = {}) {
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
    async updateName(id, name) { const u = await one('update accounts.users set name = $2 where id = $1 returning *', [id, String(name || '').trim().slice(0, 128)]); if (!u) throw problem(404, 'The account was not found.'); return asAppwrite(u); },
    async createToken(id, _length, seconds) { return { userId: id, secret: await issue('handoff', id, seconds || 900) }; },
    async delete(id) { if (!(await one('delete from accounts.users where id = $1 returning id', [id]))) throw problem(404, 'The account was not found.'); }
  };

  async function startSession(userId, oldCookie) {
    if (oldCookie) await pool.query('delete from accounts.tokens where hash = $1', [sha(oldCookie)]);
    await pool.query('update accounts.users set last_sign_in_at = now() where id = $1', [userId]);
    return issue('session', userId, SESSION_SECONDS);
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
      ctx.cookie = await startSession(user.id, ctx.session);
      return { user: asAppwrite(user) };
    },
    async redeem(body, ctx) {
      ctx.limit('redeem:' + ctx.ip, 60, 900000);
      const used = await one("delete from accounts.tokens t using accounts.users u where t.hash = $1 and t.kind = 'handoff' and t.user_id = $2 and t.expires_at > now() and u.id = t.user_id and u.active returning u.*", [sha(body.secret), String(body.userId || '')]);
      if (!used) throw problem(401, 'This link has expired.');
      ctx.cookie = await startSession(used.id, ctx.session);
      return { user: asAppwrite(used) };
    },
    async get(_body, ctx) { return { user: asAppwrite(await ctx.user()) }; },
    async token(_body, ctx) { const user = await ctx.user(); return { jwt: await issue('access', user.id, ACCESS_SECONDS, user.token) }; },
    async name(body, ctx) { return { user: await users.updateName((await ctx.user()).id, body.name) }; },
    async signOut(_body, ctx) { if (ctx.session) await pool.query("delete from accounts.tokens where hash = $1 and kind = 'session'", [sha(ctx.session)]); ctx.cookie = ''; return {}; },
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
    const blocked = guard(event, { name: 'account', limit: 3000, windowMs: 600000, maxBody: 5000 }); // every till of a shop shares one address
    if (blocked) return blocked;
    const h = event.headers || {}, ctx = {
      ip: clientIp(event), origin: siteOrigin(h.origin), cookie: undefined,
      session: (String(h.cookie || '').split(/; */).find((c) => c.startsWith(COOKIE + '=')) || '').slice(COOKIE.length + 1),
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
      const extra = ctx.cookie === undefined ? {} : { 'Set-Cookie': `${COOKIE}=${ctx.cookie}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${ctx.cookie ? SESSION_SECONDS : 0}` };
      if (action !== 'get' && action !== 'token') log.info('done', { action });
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
