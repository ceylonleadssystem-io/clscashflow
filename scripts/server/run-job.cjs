'use strict';
// Runs one scheduled job (netlify/functions/<name>.js) once and stops. systemd starts it at its times (setup.sh), apart from the web functions.
//   node run-job.cjs billing-scheduled
// The same jobs also run on Netlify, so they only do something here with SCHEDULED_JOBS=on in /etc/ceylonry/functions.env. Switch Netlify's off
// first: with both on, a card could be charged twice and a mall could get the same sales twice.
// readable-copy-scheduled is not here: it makes a readable copy of Appwrite's data, and the data in PostgreSQL is readable itself.
const JOBS = ['billing-scheduled', 'ogf-push-scheduled'];

// returns the exit code: 0 = done or switched off, 1 = failed (systemctl --failed shows it)
async function runJob(name, env) {
  if (!JOBS.includes(name)) { console.error('unknown job: ' + name); return 1; }
  if (env.SCHEDULED_JOBS !== 'on') { console.log(name + ': switched off on this server'); return 0; }
  if (!env.DATABASE_URL) { console.error(name + ': not run, DATABASE_URL is not set. A job here must never work on the data in Appwrite.'); return 1; }
  const { pool } = await require('./pg-store.cjs').start(require('../../netlify/lib/appwrite'), env.DATABASE_URL);
  try {
    const { statusCode, body } = await require('../../netlify/functions/' + name).handler({});
    console.log(name + ': ' + statusCode + ' ' + (body || ''));
    return statusCode < 400 ? 0 : 1;
  } finally { await pool.end(); }
}

module.exports = { JOBS, runJob };

if (require.main === module) runJob(process.argv[2], process.env).then((code) => process.exit(code), (error) => { console.error('job failed', error); process.exit(1); });
