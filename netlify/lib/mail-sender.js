'use strict';
// Who asks for an e-mail to be sent: a signed-in customer, or an administrator of the POS portal (who e-mails invoices). Nobody else may use our mailbox.
const { getUserFromEvent } = require('./appwrite');
const { verifyToken, isAdminEmail, canUsePortal } = require('./admin-auth');
const { getAdmin } = require('./admin-store');
const { reply, validEmail } = require('./security');

async function portalAdmin(event) {
  const headers = event.headers || {};
  const claims = verifyToken(String(headers.authorization || headers.Authorization || '').replace(/^Bearer\s+/i, ''));
  if (!claims || !isAdminEmail(claims.email)) return null;
  const record = await getAdmin(String(claims.sub || ''));
  return record && record.active && record.email === String(claims.email).toLowerCase() && canUsePortal(record) ? { id: record.id, email: record.email } : null;
}

/** { sender } or { denied }: the ready answer for somebody who is not signed in. */
async function mailSender(event) {
  const user = await getUserFromEvent(event).catch(function() { return null; });
  const sender = user && validEmail(user.email) ? user : await portalAdmin(event).catch(function() { return null; });
  return sender ? { sender } : { denied: reply(event, 401, { ok: false, error: 'Please sign in again to send this e-mail.' }) };
}

module.exports = { mailSender };
