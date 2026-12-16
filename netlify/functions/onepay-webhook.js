// Callback URL of the OnePay app (set in the OnePay merchant portal): https://<site>/.netlify/functions/onepay-webhook
// Verifies the signature, then marks the business paid / past due / cancelled from the billing events. Safe to receive an event twice:
// every change is "set the account to this state", never "add to it".
const lib = require('../lib/appwrite');
const onepay = require('../lib/onepay');
const billing = require('../lib/billing-cycle');
const log = require('../lib/log').createLogger('onepay-webhook');

const reply = function(statusCode, body) { return { statusCode, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }; };

// Events about an invoice carry only the subscription's id; the business is in the subscription's metadata.
const subscriptionOf = function(ev) {
  const o = ev.data && ev.data.object || {};
  return o.subscription && ev.type.indexOf('invoice.') === 0 ? onepay.api('GET', '/subscriptions/' + encodeURIComponent(o.subscription)) : Promise.resolve(o);
};

exports.handler = async function handler(event) {
  if (event.httpMethod !== 'POST') return reply(405, { ok: false });
  const raw = event.isBase64Encoded ? Buffer.from(event.body || '', 'base64').toString('utf8') : String(event.body || '');
  const signature = (event.headers || {})['onepay-signature'] || (event.headers || {})['OnePay-Signature'];
  if (!onepay.verifySignature(process.env.ONEPAY_HASH_SALT, raw, signature)) { log.warn('bad signature'); return reply(400, { ok: false }); }
  let ev;
  try { ev = JSON.parse(raw); } catch (_) { return reply(400, { ok: false }); }
  try {
    const sub = ev.type === 'checkout.session.completed' ? null : await subscriptionOf(ev);
    const uid = lib.clean((ev.data.object.metadata || {}).uid || (sub && sub.metadata && sub.metadata.uid), 240);
    const profileDoc = uid ? await lib.getDocument('users', uid) : null;
    const profile = profileDoc && profileDoc.data || {};
    const invoiceId = lib.clean((ev.data.object.metadata || {}).invoice, 80);
    const invoiceDoc = uid && invoiceId && (ev.type.indexOf('authorization.') === 0 || ev.type === 'payment.succeeded') ? await lib.getDocument('users/' + uid + '/posInvoices', invoiceId) : null;
    const plan = onepay.planEvent(ev, sub, profile, new Date().toISOString(), invoiceDoc && invoiceDoc.data);
    if (!plan) return reply(200, { ok: true, ignored: true });
    if (plan.capture) await onepay.api('POST', '/authorizations/' + encodeURIComponent(plan.capture) + '/capture');
    if (Object.keys(plan.patch).length) await lib.upsertDocument('users', plan.uid, Object.assign({ updatedAt: new Date().toISOString() }, plan.patch), true);
    if (plan.invoiceUpdate) await lib.upsertDocument('users/' + plan.uid + '/posInvoices', plan.invoiceUpdate.id, plan.invoiceUpdate.fields, true);
    if (plan.invoiceUpdate) await billing.recompute(lib, plan.uid); // the warning and the lock date follow the invoices
    if (plan.payment) {
      const p = plan.payment;
      await lib.upsertDocument('subscriptionPayments', p.id, Object.assign({ uid: plan.uid, email: profile.email || '', businessName: profile.posBusinessName || profile.bizName || '' }, p), true);
    }
    if (plan.cancelSubscription) await onepay.api('DELETE', '/subscriptions/' + encodeURIComponent(plan.cancelSubscription)).catch(function(e) { log.warn('old subscription not cancelled', { status: e.statusCode }); });
    log.info('event handled', { type: ev.type, uid: plan.uid });
    return reply(200, { ok: true });
  } catch (error) {
    log.error('event failed', error, { type: ev.type });
    return reply(500, { ok: false }); // OnePay retries for 3 days
  }
};
