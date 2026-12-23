'use strict';

// Invoice-based POS billing. Rules:
//  - Monthly accounts are billed on the 10th. The first (part-month) bill covers the days from the start date up to the next 10th:
//    package x days / 30, rounded to the nearest whole number (never more than one package).
//  - Yearly accounts are billed on their start date, every year.
//  - An invoice is created 5 days before its due date; unpaid 5 days after the due date the POS is deactivated (billing.js in the POS reads
//    posBillingLockAt). Relief (administrator) moves that date or waives the invoice.
//  - Paying an invoice (card, or an administrator marking it paid) moves the paid-through date (posNextPaymentDue) to the end of its period.
// All dates are Sri Lanka calendar days (UTC+5:30) written as YYYY-MM-DD.

const SL_OFFSET_MS = 19800000;
const NOTICE_DAYS = 5;
const LOCK_DAYS = 5;
const PRORATE_DAYS = 30;

// Keep in sync with pos-react/src/config/plans.js (also copied in submit-subscription-receipt.js). Enterprise is quoted, never auto-billed.
const PLAN_PRICES = { starter: { monthly: 5500, annual: 62000 }, business: { monthly: 7500, annual: 83000 }, pro: { monthly: 15500, annual: 180000 } };

const pad = function(n) { return String(n).padStart(2, '0'); };
const dayMs = function(day) { return Date.parse(day + 'T00:00:00Z'); };
const msDay = function(ms) { return new Date(ms).toISOString().slice(0, 10); };
const slDay = function(ms) { return msDay(ms + SL_OFFSET_MS); };
const addDays = function(day, n) { return msDay(dayMs(day) + n * 86400000); };
const daysBetween = function(a, b) { return Math.round((dayMs(b) - dayMs(a)) / 86400000); };
// the instant a Sri Lanka day starts
const dayStartIso = function(day) { return new Date(dayMs(day) - SL_OFFSET_MS).toISOString(); };

// the first 10th after `day`
function nextTenth(day) {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)), d = Number(day.slice(8, 10));
  if (d < 10) return y + '-' + pad(m) + '-10';
  return m === 12 ? (y + 1) + '-01-10' : y + '-' + pad(m + 1) + '-10';
}
const addYear = function(day) { return (Number(day.slice(0, 4)) + 1) + day.slice(4); };

/** The period an invoice starting on `start` covers, and whether it is a part month. */
function periodFor(start, cycle) {
  if (cycle === 'annual') return { periodStart: start, periodEnd: addYear(start), partial: false, days: 0 };
  const end = nextTenth(start);
  return { periodStart: start, periodEnd: end, partial: start.slice(8, 10) !== '10', days: daysBetween(start, end) };
}

/** The amount for a period: the package, or its share of 30 days for a part month (rounded, never above one package). */
const periodAmount = function(pkg, period) { return period.partial ? Math.min(pkg, Math.round(pkg * period.days / PRORATE_DAYS)) : pkg; };

const r2 = function(n) { return Math.round((Number(n) + Number.EPSILON) * 100) / 100; };
const fmtDay = function(day) { return new Date(day + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }); };

/** The invoice document for one period, or null when the tier cannot be billed automatically. `settings` are the business's POS settings. */
function buildInvoice(uid, settings, cycle, start, nowIso) {
  const plan = (settings && settings.plan) || {};
  const tier = String(plan.tier || 'starter').toLowerCase();
  const prices = PLAN_PRICES[tier];
  if (!prices) return null;
  const period = periodFor(start, cycle);
  const fixed = Number(plan.exceptionAmount);
  const exception = Number.isFinite(fixed) && fixed > 0;
  const extras = settings && settings.invoiceExtras;
  const extra = !exception && extras && extras.enabled && Number(extras.amount) > 0 ? Number(extras.amount) * (cycle === 'annual' ? 12 : 1) : 0;
  const pkg = exception ? fixed : prices[cycle === 'annual' ? 'annual' : 'monthly'];
  const label = 'POS ' + tier.charAt(0).toUpperCase() + tier.slice(1) + ' — ' + (cycle === 'annual' ? 'yearly' : 'monthly') + ', ' + fmtDay(period.periodStart) + ' to ' + fmtDay(period.periodEnd) + (period.partial ? ' (' + period.days + ' of ' + PRORATE_DAYS + ' days)' : '');
  const lines = [{ desc: label, qty: 1, price: periodAmount(pkg, period) }];
  if (extra) lines.push({ desc: String(extras.description || 'Additional features').slice(0, 200), qty: 1, price: periodAmount(extra, period) });
  const subtotal = r2(lines.reduce(function(t, l) { return t + l.price; }, 0));
  const tax = settings && settings.invoiceTax;
  const rate = tax && tax.enabled && !exception ? Math.min(100, Math.max(0, Number(tax.rate) || 0)) : 0;
  const taxAmount = rate > 0 ? r2(subtotal * rate / 100) : 0;
  if (taxAmount) lines.push({ desc: 'Tax (' + rate + '%)', qty: 1, price: taxAmount });
  lines.forEach(function(l) { l.total = r2(l.qty * l.price); });
  const number = 'INV-POS-' + String(uid).replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase() + '-' + start.replace(/-/g, '');
  return {
    number: number, uid: uid, createdAtUtc: nowIso, createdBy: 'billing', source: 'auto', tier: tier, period: cycle === 'annual' ? 'yearly' : 'monthly', exception: exception,
    periodStart: period.periodStart, periodEnd: period.periodEnd, dueDate: start, currency: 'LKR', lines: lines, amount: r2(subtotal + taxAmount), status: 'unpaid',
    tax: { enabled: taxAmount > 0, rate: rate, amount: taxAmount }, note: ''
  };
}

// Switched on per account by an administrator while this is being tested (account > Invoices). Off: no invoices, warnings, lock or auto pay.
const enabled = function(p) { return !!p && p.posInvoiceBilling === true; };
const isTest = function(p) { return p.posIsTestAccount === true || String(p.posAccountStatus || '').toLowerCase() === 'test'; };

/**
 * The day the next invoice starts for an account (YYYY-MM-DD), or '' when nothing is due to be invoiced yet or ever. An account on active card
 * auto-renew is not invoiced (OnePay bills it), nor is a test or disabled one.
 */
function nextStart(profile, today) {
  if (!enabled(profile) || isTest(profile) || profile.posAccountPaused === true) return '';
  if (profile.posOnepaySubscriptionId && String(profile.posSubscriptionStatus || '').toLowerCase() === 'active') return '';
  const through = profile.posPaid === true && profile.posNextPaymentDue ? slDay(Date.parse(profile.posNextPaymentDue)) : '';
  const trial = profile.posTrialEnd ? slDay(Date.parse(profile.posTrialEnd)) : '';
  const start = through || trial;
  if (!start || start.length !== 10) return '';
  return today >= addDays(start, -NOTICE_DAYS) ? start : '';
}

/** The account fields that make the POS warn and lock: from the oldest unpaid invoice, moved later by any relief. */
function lockFields(invoices, reliefUntil) {
  const unpaid = invoices.filter(function(i) { return i.status === 'unpaid' && i.dueDate; }).sort(function(a, b) { return a.dueDate < b.dueDate ? -1 : 1; });
  if (!unpaid.length) return { posBillingInvoice: '', posBillingAmount: 0, posBillingDueAt: '', posBillingLockAt: '' };
  const due = unpaid[0].dueDate.slice(0, 10);
  let lock = dayStartIso(addDays(due, LOCK_DAYS));
  if (reliefUntil && Date.parse(reliefUntil) > Date.parse(lock)) lock = new Date(Date.parse(reliefUntil)).toISOString();
  return { posBillingInvoice: unpaid[0].number || '', posBillingAmount: r2(unpaid.reduce(function(t, i) { return t + (Number(i.amount) || 0); }, 0)), posBillingDueAt: dayStartIso(due), posBillingLockAt: lock };
}

// ---- storage ---------------------------------------------------------------------------------------------------------------------------

async function invoicesOf(lib, uid) {
  const rows = await lib.queryDocuments('users/' + uid + '/posInvoices', { order: 'createdAtUtc', dir: 'desc', limit: 200 });
  return rows.map(function(r) { return Object.assign({ id: r.id }, r.data); });
}

async function settingsOf(lib, uid) {
  const ws = await lib.getDocument('users/' + uid + '/pos', 'main').catch(function() { return null; });
  return (ws && ws.data && ws.data.payload && ws.data.payload.settings) || {};
}

/** Writes the warning/lock fields from the current invoices. */
async function recompute(lib, uid, invoices) {
  const profile = ((await lib.getDocument('users', uid)) || {}).data || {};
  const list = invoices || await invoicesOf(lib, uid);
  const fields = lockFields(enabled(profile) ? list : [], profile.posBillingReliefUntil);
  await lib.upsertDocument('users', uid, Object.assign({ updatedAt: new Date().toISOString() }, fields), true);
  return fields;
}

/** Creates the invoice that is due to be created (if any), then refreshes the warning/lock fields. Safe to repeat. Returns the new invoice or null. */
async function ensure(lib, uid, nowMs) {
  const now = nowMs || Date.now();
  const profile = ((await lib.getDocument('users', uid)) || {}).data || {};
  const start = nextStart(profile, slDay(now));
  const invoices = await invoicesOf(lib, uid);
  let created = null;
  if (start && !invoices.some(function(i) { return i.periodStart === start; })) {
    created = buildInvoice(uid, await settingsOf(lib, uid), profile.posBillingCycle === 'annual' ? 'annual' : 'monthly', start, new Date(now).toISOString());
    if (created) { await lib.upsertDocument('users/' + uid + '/posInvoices', created.number, created, true); invoices.unshift(created); }
  }
  await recompute(lib, uid, invoices);
  return created;
}

/**
 * An invoice has been paid (or waived): the account is paid through the end of its period, never earlier than it already was.
 * `paid` false (waived) keeps the account out of the paid state's payment records but still extends access.
 */
async function settle(lib, uid, invoice) {
  const profile = ((await lib.getDocument('users', uid)) || {}).data || {};
  if (enabled(profile) && invoice && invoice.periodEnd) {
    const end = dayStartIso(invoice.periodEnd);
    if (!profile.posNextPaymentDue || Date.parse(end) > Date.parse(profile.posNextPaymentDue)) {
      await lib.upsertDocument('users', uid, {
        posPaid: true, posAccountPaused: false, posSubscriptionStatus: 'active', posAccountStatus: isTest(profile) ? 'test' : 'live', posBillingCycle: invoice.period === 'yearly' ? 'annual' : 'monthly',
        posNextPaymentDue: end, posPaymentReminderStatus: 'paid', updatedAt: new Date().toISOString()
      }, true);
    }
  }
  return recompute(lib, uid);
}

/** A payment confirmed outside an invoice (bank transfer): the oldest unpaid invoice is the one it pays. */
async function settleOldest(lib, uid, by) {
  if (!enabled(((await lib.getDocument('users', uid)) || {}).data)) return recompute(lib, uid);
  const unpaid = (await invoicesOf(lib, uid)).filter(function(i) { return i.status === 'unpaid'; }).sort(function(a, b) { return String(a.dueDate) < String(b.dueDate) ? -1 : 1; });
  if (!unpaid.length) return recompute(lib, uid);
  const inv = unpaid[0];
  await lib.upsertDocument('users/' + uid + '/posInvoices', inv.id, { status: 'paid', paidAtUtc: new Date().toISOString(), paidBy: by || 'admin' }, true);
  return settle(lib, uid, inv);
}

/**
 * Auto pay: charges every unpaid invoice that is due (the 10th, or the start date) to the card the business saved. `api` is onepay.api. The payment's
 * webhook (payment.succeeded) marks the invoice paid, so a charge is made once: an invoice with a charge under way is skipped, a declined one is tried
 * again on the next daily run. Returns how many charges were sent.
 */
async function autopay(lib, api, uid, nowMs) {
  const profile = ((await lib.getDocument('users', uid)) || {}).data || {};
  if (!enabled(profile) || profile.posAutopay !== true || !profile.posAutopayCustomerId || !profile.posAutopayMethod) return 0;
  const today = slDay(nowMs || Date.now());
  const due = (await invoicesOf(lib, uid)).filter(function(i) { return i.status === 'unpaid' && !i.autopayRef && String(i.dueDate || '').slice(0, 10) <= today && Number(i.amount) >= 100; });
  let sent = 0;
  for (const inv of due) {
    const res = await api('POST', '/payments', {
      customer: profile.posAutopayCustomerId, payment_method: profile.posAutopayMethod, amount: Math.round(Number(inv.amount) * 100), currency: 'lkr',
      description: 'Ceylonry POS invoice ' + inv.number, metadata: { uid: uid, invoice: inv.id }
    }, 'autopay-' + uid + '-' + inv.id + '-' + today);
    const declined = res.status === 'declined' || res.status === 'failed';
    await lib.upsertDocument('users/' + uid + '/posInvoices', inv.id, declined
      ? { autopayFailedAtUtc: new Date().toISOString(), autopayDecline: String(res.decline_code || res.message || '').slice(0, 100) }
      : { autopayRef: res.id || 'pending', autopayAtUtc: new Date().toISOString() }, true);
    if (!declined) sent += 1;
  }
  return sent;
}

module.exports = { enabled, autopay, settleOldest, NOTICE_DAYS, LOCK_DAYS, PLAN_PRICES, slDay, addDays, daysBetween, dayStartIso, nextTenth, periodFor, periodAmount, buildInvoice, nextStart, lockFields, invoicesOf, recompute, ensure, settle };
