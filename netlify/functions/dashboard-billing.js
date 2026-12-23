// What the dashboard's Billing and payments page calls: the business's POS invoices, and a card payment for one of them (OnePay).
// The amount comes from the stored invoice, never from the browser. The invoice is marked paid by onepay-webhook once the card is collected.
const { guard, reply, trustedLink } = require('../lib/security');
const lib = require('../lib/appwrite');
const onepay = require('../lib/onepay');
const billing = require('../lib/billing-cycle');
const log = require('../lib/log').createLogger('dashboard-billing');

const PUBLIC_FIELDS = ['number', 'periodStart', 'periodEnd', 'createdAtUtc', 'dueDate', 'tier', 'period', 'note', 'currency', 'lines', 'amount', 'status', 'paidAtUtc', 'paidBy', 'tax'];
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
    const profile = uid === user.id ? (own && own.data || {}) : ((await lib.getDocument('users', uid).catch(function() { return null; })) || {}).data || {};
    const enabled = !!(process.env.ONEPAY_APP_TOKEN && process.env.ONEPAY_HASH_SALT);

    if (action === 'invoices') {
      await billing.ensure(lib, uid).catch(function(e) { log.warn('invoice run failed', { status: e.statusCode }); }); // the bill that is due is made when the page is opened too
      const rows = await lib.queryDocuments(path, { order: 'createdAtUtc', dir: 'desc', limit: 100 });
      return reply(event, 200, { ok: true, cardEnabled: !!process.env.ONEPAY_APP_TOKEN, hasPhone: !!profile.posBillingPhone, invoiceBilling: billing.enabled(profile), autopay: profile.posAutopay === true, invoices: rows.map(view) });
    }

    if (action === 'pay') {
      if (!process.env.ONEPAY_APP_TOKEN || !process.env.ONEPAY_HASH_SALT) return reply(event, 503, { ok: false, error: 'Card payments are not switched on yet. Pay by bank transfer for now.' });
      const row = await lib.getDocument(path, lib.clean(body.invoiceId, 80));
      const inv = row && row.data;
      if (!inv) return reply(event, 404, { ok: false, error: 'Invoice not found.' });
      if (inv.status !== 'unpaid') return reply(event, 400, { ok: false, error: 'This invoice is not waiting for payment.' });
      const cents = Math.round(Number(inv.amount) * 100);
      const back = trustedLink(body.returnTo);
      // the phone number OnePay needs is asked once, then kept on the account and used for every later payment
      const typed = lib.clean(body.phone, 30);
      const phone = /^\+?[0-9 ()-]{7,20}$/.test(typed) ? typed : lib.clean(profile.posBillingPhone, 30);
      const email = lib.clean(user.email || (own && own.data && own.data.email), 100);
      if (!(cents >= 10000) || !back || !email || !/^\+?[0-9 ()-]{7,20}$/.test(phone)) return reply(event, 400, { ok: false, needPhone: true, error: 'Enter a contact phone number to pay by card.' });
      const first = lib.clean((user.user_metadata && user.user_metadata.name) || (own && own.data && own.data.name) || 'Customer', 100).split(' ');
      const sep = back.indexOf('?') === -1 ? '?' : '&';
      const auth = await onepay.api('POST', '/authorizations', {
        amount: cents, currency: 'lkr', description: 'Ceylonry POS invoice ' + inv.number,
        customer_first_name: first[0] || 'Customer', customer_last_name: first.slice(1).join(' ') || '-', customer_email: email, customer_phone_number: phone,
        success_url: back + sep + 'paid=' + encodeURIComponent(row.id), cancel_url: back, metadata: { uid, invoice: row.id }
      }, 'invoice-' + uid + '-' + row.id + '-' + cents);
      if (phone !== profile.posBillingPhone) await lib.upsertDocument('users', uid, { posBillingPhone: phone, updatedAt: new Date().toISOString() }, true);
      log.info('invoice payment started', { uid, invoice: row.id });
      return reply(event, 200, { ok: true, url: auth.url });
    }
    if ((action === 'autopayOn' || action === 'autopayOff') && !billing.enabled(profile)) return reply(event, 403, { ok: false, error: 'Auto pay is not available for this account yet.' });

    if (action === 'autopayOff') {
      await lib.upsertDocument('users', uid, { posAutopay: false, updatedAt: new Date().toISOString() }, true);
      log.info('auto pay off', { uid });
      return reply(event, 200, { ok: true });
    }

    if (action === 'autopayOn') {
      if (!enabled) return reply(event, 503, { ok: false, error: 'Card payments are not switched on yet. Pay by bank transfer for now.' });
      const email = lib.clean(user.email || profile.email, 320);
      const back = trustedLink(body.returnTo);
      if (!email || !back) return reply(event, 400, { ok: false, error: 'Could not start the card page from here.' });
      const sep = back.indexOf('?') === -1 ? '?' : '&';
      // OnePay's hosted page saves the card (a small check charge is reversed); onepay-webhook then switches auto pay on
      const session = await onepay.api('POST', '/checkout/sessions', { mode: 'setup', customer_email: email, success_url: back + sep + 'autopay=done', cancel_url: back, metadata: { uid, autopay: '1' } });
      log.info('auto pay card page started', { uid });
      return reply(event, 200, { ok: true, url: session.url });
    }
    return reply(event, 400, { ok: false, error: 'Unknown action.' });
  } catch (error) {
    log.error('dashboard billing failed', error);
    return reply(event, 502, { ok: false, error: 'Billing could not be loaded. Please try again.' });
  }
};
