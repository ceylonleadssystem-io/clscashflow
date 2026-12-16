// What the dashboard's Billing and payments page calls: the business's POS invoices, and a card payment for one of them (OnePay).
// The amount comes from the stored invoice, never from the browser. The invoice is marked paid by onepay-webhook once the card is collected.
const { guard, reply, trustedLink } = require('../lib/security');
const lib = require('../lib/appwrite');
const onepay = require('../lib/onepay');
const log = require('../lib/log').createLogger('dashboard-billing');

const PUBLIC_FIELDS = ['number', 'createdAtUtc', 'dueDate', 'tier', 'period', 'note', 'currency', 'lines', 'amount', 'status', 'paidAtUtc', 'paidBy', 'tax'];
const view = function(row) { const out = { id: row.id }; PUBLIC_FIELDS.forEach(function(k) { if (row.data[k] !== undefined) out[k] = row.data[k]; }); return out; };

exports.handler = async function handler(event) {
  const blocked = guard(event, { name: 'dashboard-billing', methods: ['POST'], limit: 40, windowMs: 600000, maxBody: 5000 });
  if (blocked) return blocked;
  try {
    const user = await lib.getUserFromEvent(event);
    if (!user || !user.id) return reply(event, 401, { ok: false, error: 'Sign in first.' });
    let body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (_) { /* empty */ }
    const own = await lib.getDocument('users', user.id).catch(function() { return null; });
    const uid = lib.clean(own && own.data && own.data.ownerUid, 240) || user.id;
    const path = 'users/' + uid + '/posInvoices';
    const action = String(body.action || 'invoices');

    if (action === 'invoices') {
      const rows = await lib.queryDocuments(path, { order: 'createdAtUtc', dir: 'desc', limit: 100 });
      return reply(event, 200, { ok: true, cardEnabled: !!process.env.ONEPAY_APP_TOKEN, invoices: rows.map(view) });
    }

    if (action === 'pay') {
      if (!process.env.ONEPAY_APP_TOKEN || !process.env.ONEPAY_HASH_SALT) return reply(event, 503, { ok: false, error: 'Card payments are not switched on yet. Pay by bank transfer for now.' });
      const row = await lib.getDocument(path, lib.clean(body.invoiceId, 80));
      const inv = row && row.data;
      if (!inv) return reply(event, 404, { ok: false, error: 'Invoice not found.' });
      if (inv.status !== 'unpaid') return reply(event, 400, { ok: false, error: 'This invoice is not waiting for payment.' });
      const cents = Math.round(Number(inv.amount) * 100);
      const back = trustedLink(body.returnTo);
      const phone = lib.clean(body.phone, 30);
      const email = lib.clean(user.email || (own && own.data && own.data.email), 100);
      if (!(cents >= 10000) || !back || !email || !/^\+?[0-9 ()-]{7,20}$/.test(phone)) return reply(event, 400, { ok: false, error: 'Enter a contact phone number to pay by card.' });
      const first = lib.clean((user.user_metadata && user.user_metadata.name) || (own && own.data && own.data.name) || 'Customer', 100).split(' ');
      const sep = back.indexOf('?') === -1 ? '?' : '&';
      const auth = await onepay.api('POST', '/authorizations', {
        amount: cents, currency: 'lkr', description: 'Ceylonry POS invoice ' + inv.number,
        customer_first_name: first[0] || 'Customer', customer_last_name: first.slice(1).join(' ') || '-', customer_email: email, customer_phone_number: phone,
        success_url: back + sep + 'paid=' + encodeURIComponent(row.id), cancel_url: back, metadata: { uid, invoice: row.id }
      }, 'invoice-' + uid + '-' + row.id + '-' + cents);
      log.info('invoice payment started', { uid, invoice: row.id });
      return reply(event, 200, { ok: true, url: auth.url });
    }
    return reply(event, 400, { ok: false, error: 'Unknown action.' });
  } catch (error) {
    log.error('dashboard billing failed', error);
    return reply(event, 502, { ok: false, error: 'Billing could not be loaded. Please try again.' });
  }
};
