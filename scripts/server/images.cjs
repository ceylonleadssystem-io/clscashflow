'use strict';
// Pictures on our own server (product photos, business logo, receipt QR) instead of an Appwrite bucket. The files are in <dir>, served by Caddy at
// /images/<name> (scripts/server/Caddyfile); the table "images" says whose they are. Like before, anyone who has the link can see a picture: receipts
// and order e-mails show them. The name is random, so links cannot be guessed, and a file never changes, so browsers may keep it.
const crypto = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');

const MAX_ACCOUNT_BYTES = 500e6; // the database is on the same disk: one account must not be able to fill it
// what the file really is, not what the sender calls it
const SIGNATURES = {
  jpg: (b) => b.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff])),
  png: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
  webp: (b) => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'
};
const SCHEMA = `create table if not exists images (name text primary key, owner_uid text not null, kind text not null, bytes integer not null, created_at timestamptz not null default now());
create index if not exists images_owner on images (owner_uid)`;
const refuse = (statusCode, message) => Object.assign(new Error(message), { statusCode });

function createImages(pool, { dir, site, maxAccountBytes = MAX_ACCOUNT_BYTES }) {
  return {
    async migrate(client) { await client.query(SCHEMA); if (dir) await fs.mkdir(dir, { recursive: true, mode: 0o755 }); },
    async add(uid, kind, type, buffer) {
      if (!dir) throw refuse(503, 'Pictures are not set up on this server yet.');
      if (!Object.hasOwn(SIGNATURES, type) || !SIGNATURES[type](buffer)) throw refuse(400, 'This is not a JPEG, PNG or WebP image.');
      const used = Number((await pool.query('select coalesce(sum(bytes), 0) as used from images where owner_uid = $1', [uid])).rows[0].used);
      if (used + buffer.length > maxAccountBytes) throw refuse(413, 'The picture space of this account is full.');
      const name = crypto.randomUUID() + '.' + type, file = path.join(dir, name);
      try {
        await fs.writeFile(file, buffer, { flag: 'wx', mode: 0o644, flush: true });
        await pool.query('insert into images (name, owner_uid, kind, bytes) values ($1, $2, $3, $4)', [name, uid, kind, buffer.length]);
      } catch (error) { await fs.rm(file, { force: true }); throw error; }
      return { id: name, url: new URL('/images/' + name, site()).href };
    },
    async list(uid) { return (await pool.query('select name from images where owner_uid = $1 order by created_at, name', [uid])).rows.map((r) => ({ id: r.name, name: r.name })); },
    // the file first: when that fails its row stays, and deleting can be repeated. Only names in the table are touched.
    async remove(names) {
      for (const { name } of (await pool.query('select name from images where name = any($1)', [names])).rows) {
        await fs.rm(path.join(dir, path.basename(name)), { force: true });
        await pool.query('delete from images where name = $1', [name]);
      }
    }
  };
}

module.exports = { createImages };
