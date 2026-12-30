// Runs every 15 minutes (schedule in netlify.toml) and copies changed POS data into the readable tables, see netlify/lib/readable-copy.js.
// Does nothing until scripts/setup-readable-db.mjs has created the database.
const lib = require('../lib/appwrite');
const copy = require('../lib/readable-copy');
const log = require('../lib/log').createLogger('readable-copy-scheduled');

exports.handler = async function handler() {
  try {
    const result = await copy.runCopy(copy.realDeps(lib), { budgetMs: 20000, log }); // scheduled functions are stopped after 30 seconds
    log.info('readable copy', result);
    return { statusCode: 200, body: JSON.stringify(result) };
  } catch (error) {
    log.error('readable copy failed', error);
    return { statusCode: 500, body: 'readable copy failed' };
  }
};
