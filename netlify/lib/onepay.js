'use strict';

// OnePay (onepay.lk) Billing API v4: card subscriptions for the POS plans.
// Docs: https://docs.onepay.lk/api-documentation/v4/how-it-works
// The POS keeps its own account fields (posPaid, posNextPaymentDue, ...); `planEvent` turns an OnePay event into the change to
// make to them, so the bank-transfer flow and the card flow end in the same state and the paywall needs no change.

const crypto = require('crypto');
const billing = require('./billing-cycle');
const { refuseChanges } = require('./closed');

const API = 'https://api.onepay.lk/v4';
const TIERS = ['starter', 'business', 'pro']; // Enterprise is a one-time, quoted price: not sold by card
const TOLERANCE_SECONDS = 300;

const priceKey = function(tier, cycle) { return 'pos_' + tier + '_' + (cycle === 'annual' ? 'yearly' : 'monthly'); };

// OnePay-Signature: t=<unix seconds>,v1=<hex of HMAC-SHA256(hash salt, "<t>." + raw body)>
function verifySignature(secret, rawBody, header, nowSeconds) {
  if (!secret || !header) return false;
  const parts = {};
  String(header).split(',').forEach(function(item) { const i = item.indexOf('='); if (i > 0) parts[item.slice(0, i).trim()] = item.slice(i + 1).trim(); });
  const t = Number(parts.t);
  if (!Number.isFinite(t) || !parts.v1) return false;
  if (Math.abs((nowSeconds == null ? Date.now() / 1000 : nowSeconds) - t) > TOLERANCE_SECONDS) return false;
  const expected = crypto.createHmac('sha256', secret).update(t + '.' + rawBody).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(parts.v1);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// One call to the Billing API. POSTs carry an Idempotency-Key so a retry never charges or subscribes twice.
async function api(method, path, body, idempotencyKey, fetchImpl) {
  refuseChanges(method); // no charge whose result could not be saved
  const token = process.env.ONEPAY_APP_TOKEN;
  if (!token) throw Object.assign(new Error('OnePay is not configured.'), { statusCode: 503 });
  const headers = { Authorization: token };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (method === 'POST') headers['Idempotency-Key'] = idempotencyKey || crypto.randomUUID();
  const res = await (fetchImpl || fetch)(API + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const json = await res.json().catch(function() { return {}; });
  if (!res.ok) throw Object.assign(new Error((json.error && json.error.message) || 'OnePay request failed (' + res.status + ').'), { statusCode: res.status, code: json.error && json.error.code });
  return json;
}

const iso = function(seconds) { return new Date(seconds * 1000).toISOString(); };

// one billing period after `start` (same rule as the administrator's "record payment")
function addPeriod(start, cycle) {
  const date = new Date(start);
  if (cycle === 'annual') date.setUTCFullYear(date.getUTCFullYear() + 1);
  else date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString();
}

/**
 * What an OnePay event changes. `sub` is the subscription the event is about (fetched for invoice events, which only carry its id) and
 * `profile` the current users/{uid} document. Returns null when the event needs nothing, else
 * { uid, patch, payment?, cancelSubscription?, capture?, invoiceUpdate? } for the caller to write. `invoice` is the POS invoice an
 * authorization (a one-off card payment from the dashboard) was started for.
 */
function planEvent(event, sub, profile, nowIso, invoice) {
  const obj = event && event.data && event.data.object || {};
  profile = profile || {};
  const meta = function(o) { return (o && o.metadata) || {}; };
  switch (event && event.type) {
    case 'checkout.session.completed': {
      // a card saved for auto pay: invoices are charged to it on their due date (billing-scheduled)
      if (obj.mode === 'setup' && meta(obj).uid && meta(obj).autopay && obj.customer && obj.payment_method) {
        return { uid: meta(obj).uid, patch: { posAutopay: true, posAutopayCustomerId: obj.customer, posAutopayMethod: obj.payment_method, posAutopayAtUtc: nowIso } };
      }
      if (obj.mode !== 'subscription' || !obj.subscription || !meta(obj).uid) return null;
      const old = profile.posOnepaySubscriptionId;
      return {
        uid: meta(obj).uid,
        patch: { posOnepayCustomerId: obj.customer || '', posOnepaySubscriptionId: obj.subscription, posOnepayCancelAtPeriodEnd: false, posBillingCycle: meta(obj).cycle === 'annual' ? 'annual' : 'monthly' },
        // a new checkout replaces the old subscription (a new card after a decline, or another plan), so it never bills twice
        cancelSubscription: old && old !== obj.subscription ? old : ''
      };
    }
    case 'invoice.paid': {
      if (!sub || !meta(sub).uid || !obj.period_end) return null;
      const cycle = meta(sub).cycle === 'annual' ? 'annual' : 'monthly';
      const cents = Number(obj.amount_paid != null ? obj.amount_paid : obj.amount_due != null ? obj.amount_due : obj.total);
      return {
        uid: meta(sub).uid,
        patch: {
          posPaid: true, posAccountPaused: false, posSubscriptionStatus: 'active', posAccountStatus: profile.posAccountStatus === 'test' ? 'test' : 'live',
          posBillingCycle: cycle, posPaymentVerifiedAtUtc: nowIso, posNextPaymentDue: iso(obj.period_end), posPaymentReminderStatus: 'paid'
        },
        payment: {
          id: 'onepay-' + obj.id, status: 'verified', source: 'onepay', plan: 'pos', tier: meta(sub).tier || '', billingCycle: cycle,
          amountLkr: Number.isFinite(cents) ? cents / 100 : 0, currency: 'LKR', period: nowIso.slice(0, 7), receivedAtUtc: nowIso, verifiedAtUtc: nowIso, onepayInvoiceId: obj.id
        }
      };
    }
    case 'invoice.payment_failed':
      // access carries on until the due date plus its one-day grace (billing.js); the customer is asked for a new card
      return sub && meta(sub).uid && profile.posOnepaySubscriptionId === sub.id ? { uid: meta(sub).uid, patch: { posSubscriptionStatus: 'past_due', posPaymentReminderStatus: 'failed' } } : null;
    case 'customer.subscription.updated':
      return meta(obj).uid && profile.posOnepaySubscriptionId === obj.id ? { uid: meta(obj).uid, patch: { posOnepayCancelAtPeriodEnd: obj.cancel_at_period_end === true } } : null;
    case 'customer.subscription.deleted':
      // ignore the end of a subscription that a newer checkout already replaced
      return meta(obj).uid && profile.posOnepaySubscriptionId === obj.id ? { uid: meta(obj).uid, patch: { posPaid: false, posSubscriptionStatus: 'canceled', posOnepayCancelAtPeriodEnd: false } } : null;
    case 'authorization.authorized': {
      // the customer's card is held for a dashboard invoice: collect it now
      const m = meta(obj);
      return m.uid && m.invoice && invoice && invoice.status !== 'paid' ? { uid: m.uid, patch: {}, capture: obj.id } : null;
    }
    case 'payment.failed': {
      const m = meta(obj);
      if (!m.uid || !m.invoice) return null;
      return { uid: m.uid, patch: {}, invoiceUpdate: { id: m.invoice, fields: { autopayRef: '', autopayFailedAtUtc: nowIso, autopayDecline: String(obj.decline_code || obj.message || '').slice(0, 100) } } }; // tried again on the next daily run
    }
    case 'payment.succeeded':
    case 'authorization.captured': {
      const m = meta(obj);
      if (!m.uid || !m.invoice || !invoice || invoice.status === 'paid') return null; // paid already: a repeated event must not extend access twice
      // an invoice with a period (made by the billing run) is paid through the end of that period; an older administrator invoice adds one period
      const cycle = invoice.period === 'yearly' ? 'annual' : invoice.period === 'monthly' ? 'monthly' : profile.posBillingCycle === 'annual' ? 'annual' : 'monthly';
      const base = new Date(Math.max(Date.parse(nowIso), Date.parse(profile.posNextPaymentDue || '') || 0)).toISOString();
      return {
        uid: m.uid,
        patch: {
          posPaid: true, posAccountPaused: false, posSubscriptionStatus: 'active', posAccountStatus: profile.posAccountStatus === 'test' ? 'test' : 'live',
          posPaymentVerifiedAtUtc: nowIso, posBillingCycle: cycle, posNextPaymentDue: invoice.periodEnd ? billing.dayStartIso(invoice.periodEnd) : addPeriod(base, cycle), posPaymentReminderStatus: 'paid'
        },
        payment: {
          id: 'onepay-' + obj.id, status: 'verified', source: 'onepay-invoice', plan: 'pos', tier: invoice.tier || '', billingCycle: cycle,
          amountLkr: Number(obj.amount) / 100 || 0, currency: 'LKR', period: nowIso.slice(0, 7), receivedAtUtc: nowIso, verifiedAtUtc: nowIso, onepayInvoiceId: m.invoice
        },
        invoiceUpdate: { id: m.invoice, fields: { status: 'paid', paidAtUtc: nowIso, paidBy: event.type === 'payment.succeeded' ? 'auto pay' : 'card', onepayAuthorizationId: obj.id, onepayTransactionId: obj.onepay_transaction_id || '' } }
      };
    }
    default:
      return null;
  }
}

module.exports = { API, TIERS, priceKey, verifySignature, api, planEvent };
