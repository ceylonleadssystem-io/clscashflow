// The maintenance switch for moving day: SITE_CLOSED=on makes this site refuse every change, while reading and signing in still work.
// Checked where changes leave for the database (lib/appwrite.js) and the card company (lib/onepay.js), so no function can go around it.
const MESSAGE = 'Ceylonry is moving to a new server, so changes cannot be saved online for a short while. Please try again soon.';

function isClosed() { return process.env.SITE_CLOSED === 'on'; }
function refuseChanges(method) {
  if (isClosed() && String(method).toUpperCase() !== 'GET') throw Object.assign(new Error(MESSAGE), { statusCode: 503, closed: true });
}

module.exports = { isClosed, refuseChanges };
