const { siteOrigin, siteUrl } = require('../lib/security');
const { appwriteAdmin } = require('../lib/appwrite');
const { isAdminEmail, verifyToken, canUsePortal } = require('../lib/admin-auth');
const { getAdmin, audit } = require('../lib/admin-store');
const log = require('../lib/log').createLogger('pos-admin-data');
const lib = require('../lib/appwrite');
const { createPurger, realDeps, businessLabel, confirmWord } = require('../lib/account-purge');
const { cleanNewAccount, cleanPassword, buildNewAccount, BUSINESS_TYPES } = require('../lib/new-account');
const configMerge = require('../lib/config-merge');
const { appsUsed } = require('../lib/apps-used');
const billing = require('../lib/billing-cycle');
const { packResponse } = require('../lib/gz');


function headers() {
  return {
    'Content-Type': 'application/json',
    'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
    'Netlify-CDN-Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': siteOrigin(siteUrl()),
    Vary: 'Origin',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  };
}

function response(statusCode, body) {
  return { statusCode, headers: headers(), body: JSON.stringify(body) };
}

function clean(value, max) {
  const text = String(value == null ? '' : value).trim();
  return max ? text.slice(0, max) : text;
}

function serialize(value) {
  if (!value) return value;
  if (value && typeof value.toDate === 'function') return value.toDate().toISOString();
  if (Array.isArray(value)) return value.map(serialize);
  if (typeof value === 'object') {
    const out = {};
    Object.keys(value).forEach(function(key) { out[key] = serialize(value[key]); });
    return out;
  }
  return value;
}

// Administrators sign in through pos-admin-login (separate admin database); this function only
// accepts the short-lived token that endpoint issues. The admin record is re-read on every
// request, so deactivating an administrator takes effect immediately.
async function verifyAdmin(event) {
  const auth = event.headers.authorization || event.headers.Authorization || '';
  const match = String(auth).match(/^Bearer\s+(.+)$/i);
  const deny = function(status, reason, message) { log.warn('admin auth denied', { reason }); const err = new Error(message); err.statusCode = status; return err; };
  if (!match) throw deny(401, 'missing-token', 'POS admin sign-in is required.');
  const claims = verifyToken(match[1]);
  if (!claims) throw deny(401, 'invalid-or-expired-token', 'Your administrator session has expired. Please sign in again.');
  if (!isAdminEmail(claims.email)) throw deny(403, 'not-an-admin-address', 'This account is not authorized for the POS developer portal.');
  const record = await getAdmin(String(claims.sub || ''));
  if (!record || !record.active || record.email !== String(claims.email).toLowerCase()) throw deny(403, 'admin-inactive', 'This administrator account is not active.');
  if (!canUsePortal(record)) throw deny(403, 'support-only', 'This account can only use live support.');
  return { id: record.id, email: record.email };
}

async function readRows(db, path, order, limit) {
  let query = db.collection(path);
  if (order) query = query.orderBy(order, 'desc');
  if (limit) query = query.limit(limit);
  const snap = await query.get();
  return snap.docs.map(function(doc) { return { id: doc.id, data: serialize(doc.data() || {}) }; });
}

function isPosUser(data) {
  data = data || {};
  return data.posEnabled === true || data.posPlan === 'pos' || data.plan === 'pos' || data.currentPlan === 'pos' || /(^|-)pos($|-)/i.test(String(data.product || ''));
}

function paymentState(data) {
  const status = clean(data.posSubscriptionStatus || (data.posPaid ? 'active' : 'trial')).toLowerCase();
  return {
    paid: data.posPaid === true,
    status,
    billingCycle: clean(data.posBillingCycle || 'monthly'),
    trialEnd: serialize(data.posTrialEnd || ''),
    nextPaymentDue: serialize(data.posNextPaymentDue || ''),
    lastPaymentAt: serialize(data.posLastPaymentSlipAt || data.posPaymentVerifiedAtUtc || ''),
    reminderStatus: clean(data.posPaymentReminderStatus || '')
  };
}

function isTestAccount(data) {
  return data && (data.posIsTestAccount === true || data.isTestAccount === true || String(data.customerType || '').toLowerCase() === 'test');
}

const ACCOUNT_STATUSES = ['trial', 'test', 'live'];

// One status for the account, worked out from its billing so the label and the billing never disagree: Test (a demo, never asked for
// payment), Live (paid: a verified or manually recorded payment) or Trial (not paid yet).
function accountStatus(data) {
  data = data || {};
  if (isTestAccount(data) || String(data.posAccountStatus || '').toLowerCase() === 'test') return 'test';
  const billing = String(data.posSubscriptionStatus || '').toLowerCase();
  return data.posPaid === true || billing === 'active' || billing === 'manual-paid' ? 'live' : 'trial';
}

// The billing fields that go with choosing an account status, so choosing Live or Trial changes the billing too.
function billingPatchForStatus(profile, status, now) {
  if (status === 'test') return {}; // a demo account: billing is left as it is, the POS never asks it for payment
  const keep = profile.posAccountPaused === true ? {} : null; // a disabled account stays disabled: its subscription status is not touched
  if (status === 'live') {
    const cycle = clean(profile.posBillingCycle || 'monthly') === 'annual' ? 'annual' : 'monthly';
    const due = Date.parse(profile.posNextPaymentDue || '');
    return Object.assign({ posPaid: true, posNextPaymentDue: due > Date.parse(now) ? profile.posNextPaymentDue : addBillingPeriod(now, cycle), posPaymentReminderStatus: 'paid' }, keep || { posSubscriptionStatus: 'manual-paid' });
  }
  return Object.assign({ posPaid: false }, keep || { posSubscriptionStatus: 'trial' });
}

// The new trial end when a trial is extended by `days`: counted from today, or from the current end when that is still ahead.
function extendedTrialEnd(current, days, nowMs) {
  const base = Math.max(nowMs, Date.parse(current || '') || 0);
  return new Date(base + days * 86400000).toISOString();
}

function clampNum(v, min, max) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : min;
}

function limitOrNull(v) { const n = v === null || v === '' || v === undefined ? NaN : Math.floor(Number(v)); return Number.isFinite(n) ? Math.max(1, n) : null; }
function cleanSubscription(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return;
  return {
    enforced: v.enforced !== false,
    planId: clean(v.planId, 60),
    name: clean(v.name, 80),
    maxUsers: limitOrNull(v.maxUsers),
    maxLocations: limitOrNull(v.maxLocations),
    featuresOff: Array.from(new Set((Array.isArray(v.featuresOff) ? v.featuresOff : []).map(String).filter(function(id) { return /^[A-Za-z0-9._-]{1,80}$/.test(id); }))).slice(0, 300),
    custom: (Array.isArray(v.custom) ? v.custom : []).map(function(c) { return { label: clean(c && c.label, 80), value: clean(c && c.value, 160) }; }).filter(function(c) { return c.label; }).slice(0, 30),
    assignedAt: new Date().toISOString()
  };
}

// Founders plan templates: constraint sets an administrator defines for founding customers (kept server-side, never in a client workspace).
function cleanFounders(list) {
  return (Array.isArray(list) ? list : []).slice(0, 50).map(function(t) {
    const c = cleanSubscription(Object.assign({}, t, { enforced: true })) || {};
    return { id: clean(t && t.id, 60) || 'founders-' + Math.random().toString(36).slice(2, 8), name: clean(t && t.name, 80) || 'Founders', price: Math.max(0, Number(t && t.price) || 0), notes: clean(t && t.notes, 400), maxUsers: c.maxUsers, maxLocations: c.maxLocations, featuresOff: c.featuresOff || [], custom: c.custom || [] };
  });
}

// Validators for the newer saveSettings keys; return undefined to skip an invalid value.
const SETTING_SANITIZERS = {
  invoiceExtras: function(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return;
    return { enabled: v.enabled === true, description: clean(v.description, 200), amount: clampNum(v.amount, 0, 1e12) };
  },
  invoiceTax: function(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return;
    return { enabled: v.enabled === true, rate: clampNum(v.rate, 0, 100) };
  },
  businessCategory: function(v) { return typeof v === 'string' ? clean(v, 40) : undefined; },
  // chosen once by the business at setup; afterwards only changed here. The list (lib/new-account.js) matches pos-react/src/config/presets.js ADMIN_BUSINESS_TYPE_OPTIONS.
  businessType: function(v) { return BUSINESS_TYPES.indexOf(v) >= 0 ? v : undefined; },
  businessTypeLocked: function(v) { return v === true ? true : undefined; },
  // The plan assigned to this business: how many users and locations it may have and which features are forced off. null removes it.
  subscription: function(v) { return v === null ? { enforced: false } : cleanSubscription(v); }
};

// Sales summary that travels with each account in the list: 7 and 30 day totals, the last sale and 30 daily sales figures.
// Same rules as pos-react/src/domain/adminAnalytics.js rollup(): only completed and partly refunded sales count, "sales" is the sale total.
function salesRollup(sales, payload) {
  var DAY = 86400000, today = new Date().toISOString().slice(0, 10);
  var start = Date.parse(today) - 29 * DAY, daily = [], orders = [];
  for (var i = 0; i < 30; i++) { daily.push(0); orders.push(0); }
  var last = '';
  (Array.isArray(sales) ? sales : []).forEach(function(s) {
    var status = s && s.status || 'completed';
    if (status !== 'completed' && status !== 'partially_refunded') return;
    var at = String(s.createdAt || s.date || '');
    if (at > last) last = at;
    var idx = Math.round((Date.parse(String(s.date || at).slice(0, 10)) - start) / DAY);
    if (idx >= 0 && idx < 30) { daily[idx] += Number(s.total) || 0; orders[idx] += 1; }
  });
  function sum(a, from) { return a.slice(from).reduce(function(x, y) { return x + y; }, 0); }
  // when the business trades: orders, sales and people selling per hour of the day on the business's clock (same rules as adminAnalytics.js hourlyActivity)
  var fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Colombo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  var from = new Date(start).toISOString().slice(0, 10), hOrders = [], hSales = [], hSellers = [], days = {};
  for (var h = 0; h < 24; h++) { hOrders.push(0); hSales.push(0); hSellers.push({}); }
  (Array.isArray(sales) ? sales : []).forEach(function(s) {
    var status = s && s.status || 'completed';
    if (status !== 'completed' && status !== 'partially_refunded') return;
    var d = new Date(s.createdAt || s.date);
    if (isNaN(d.getTime())) return;
    var p = {}; fmt.formatToParts(d).forEach(function(x) { p[x.type] = x.value; });
    var day = p.year + '-' + p.month + '-' + p.day, hour = Number(p.hour) % 24;
    if (day < from) return;
    days[day] = true;
    hOrders[hour] += 1; hSales[hour] += Number(s.total) || 0;
    (hSellers[hour][day] = hSellers[hour][day] || {})[s.staffId || '?'] = true;
  });
  var activeDays = Math.max(1, Object.keys(days).length);
  var sellers = hSellers.map(function(byDay) { return Object.keys(byDay).reduce(function(n, k) { return n + Object.keys(byDay[k]).length; }, 0) / activeDays; });
  return { orders30: sum(orders, 0), sales30: sum(daily, 0), orders7: sum(orders, 23), sales7: sum(daily, 23), daily: daily, hourly: { orders: hOrders, sales: hSales, sellers: sellers, activeDays: Object.keys(days).length }, insights: insightsRollup(Object.assign({}, payload, { sales: sales })), lastSaleAt: last };
}

// Deeper summary per business (churn, activation, heat map, payment mix, losses, kitchen speed). Same rules as pos-react/src/domain/adminInsights.js
// insightRollup(); tests/adminInsightsParity.test.js runs both on the same data and requires equal results.
function insightsRollup(payload) {
  var DAY = 86400000, TZ = 'Asia/Colombo';
  var fmt = new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
  function parts(at) { var p = {}; fmt.formatToParts(new Date(at)).forEach(function(x) { p[x.type] = x.value; }); return { day: p.year + '-' + p.month + '-' + p.day, hour: Number(p.hour) % 24 }; }
  function num(v) { return Number(v) || 0; }
  function r1(n) { return Math.round(n * 10) / 10; }
  var today = new Date().toISOString().slice(0, 10);
  var start30 = new Date(Date.parse(today) - 29 * DAY).toISOString().slice(0, 10), start60 = new Date(Date.parse(today) - 59 * DAY).toISOString().slice(0, 10);
  var sales = Array.isArray(payload && payload.sales) ? payload.sales : [];
  var out = { saleCount: 0, firstSaleAt: '', salesDays30: 0, prev30: { orders: 0, sales: 0 }, heat: [], items30: 0, gross30: 0, records30: 0, payments: {}, channels: {}, refunds: { count: 0, amount: 0 }, voids: { count: 0, amount: 0 }, discounts: { count: 0, amount: 0 }, cash: { shifts: 0, net: 0, abs: 0 }, kitchen: { tickets: 0, avgMinutes: 0, medianMinutes: 0 } };
  for (var i = 0; i < 168; i++) out.heat.push(0);
  var days = {};
  sales.forEach(function(s) {
    var at = String(s.createdAt || s.date || ''), status = s.status || 'completed', active = status === 'completed' || status === 'partially_refunded';
    if (active) { out.saleCount += 1; if (at && (!out.firstSaleAt || at < out.firstSaleAt)) out.firstSaleAt = at; }
    var d = at && !isNaN(new Date(at).getTime()) ? parts(at) : null;
    if (!d || d.day < start60) return;
    if (d.day < start30) { if (active) { out.prev30.orders += 1; out.prev30.sales += num(s.total); } return; }
    out.records30 += 1;
    if (status === 'voided') { out.voids.count += 1; out.voids.amount += num(s.voidAmount != null ? s.voidAmount : (s.originalTotal != null ? s.originalTotal : s.total)); }
    (s.refunds || []).forEach(function(r) { out.refunds.count += 1; out.refunds.amount += num(r.amount); });
    if (!active) return;
    days[d.day] = true;
    out.heat[((new Date(d.day + 'T00:00:00Z').getUTCDay() + 6) % 7) * 24 + d.hour] += 1;
    var items = 0, discount = 0;
    (s.lines || []).forEach(function(l) { var v = num(l.price) * num(l.qty); if (l.isDiscount) discount += -v; else if (!l.isServiceCharge) { items += num(l.qty); out.gross30 += v; } });
    out.items30 += items;
    if (discount > 0) { out.discounts.count += 1; out.discounts.amount += discount; }
    var pay = s.payment || 'Other', p = out.payments[pay] || (out.payments[pay] = { orders: 0, sales: 0 }); p.orders += 1; p.sales += num(s.total);
    var ch = s.orderChannel || 'Other', c = out.channels[ch] || (out.channels[ch] = { orders: 0, sales: 0 }); c.orders += 1; c.sales += num(s.total);
  });
  out.salesDays30 = Object.keys(days).length;
  (Array.isArray(payload && payload.cashShifts) ? payload.cashShifts : []).forEach(function(sh) {
    if (sh.status !== 'closed' || !sh.closedAt || parts(sh.closedAt).day < start30) return;
    out.cash.shifts += 1; out.cash.net += num(sh.variance); out.cash.abs += Math.abs(num(sh.variance));
  });
  var mins = [];
  (Array.isArray(payload && payload.kitchenTickets) ? payload.kitchenTickets : []).forEach(function(t) {
    if (t.destination !== 'KDS' || ['ready', 'done'].indexOf(t.status) < 0 || !t.createdAt || !t.updatedAt) return;
    if (parts(t.createdAt).day < start30) return;
    var m = (new Date(t.updatedAt).getTime() - new Date(t.createdAt).getTime()) / 60000;
    if (m > 0 && m < 240) mins.push(m);
  });
  if (mins.length) { mins.sort(function(a, b) { return a - b; }); out.kitchen = { tickets: mins.length, avgMinutes: r1(mins.reduce(function(a, b) { return a + b; }, 0) / mins.length), medianMinutes: r1(mins[Math.floor(mins.length / 2)]) }; }
  ['refunds', 'voids', 'discounts'].forEach(function(k) { out[k].amount = Math.round(out[k].amount); });
  out.gross30 = Math.round(out.gross30); out.cash.net = Math.round(out.cash.net); out.cash.abs = Math.round(out.cash.abs); out.prev30.sales = Math.round(out.prev30.sales);
  function top(o) { var res = {}; Object.keys(o).sort(function(a, b) { return o[b].sales - o[a].sales; }).slice(0, 8).forEach(function(k) { res[k] = { orders: o[k].orders, sales: Math.round(o[k].sales) }; }); return res; }
  out.payments = top(out.payments); out.channels = top(out.channels);
  return out;
}

function addBillingPeriod(start, cycle) {
  const date = new Date(start);
  if (cycle === 'annual') date.setUTCFullYear(date.getUTCFullYear() + 1);
  else date.setUTCMonth(date.getUTCMonth() + 1);
  return date.toISOString();
}

function defaultWorkspace(uid, profile) {
  return {
    accountUid: uid,
    products: [], modifiers: [], customers: [], sales: [], inventory: [], stockMovements: [],
    users: [], locations: [{ id: 'loc-main', name: 'Main Location', code: 'MAIN', active: true, createdAt: new Date().toISOString() }], locationAudit: [], stockTransfers: [], timeEntries: [], cashShifts: [], supportAudit: [], categories: [], voidOrders: [],
    openOrders: [], customerCommunications: [], appointments: [], memberships: [], prescriptions: [],
    medicineBatches: [], commissionPayments: [], vehicles: [], detailPackages: [], detailJobs: [], kitchenTickets: [],
    settings: { business: profile.posBusinessName || profile.bizName || 'My Business', email: profile.email || '', businessType: 'other', onboardingComplete: false }
  };
}

function productKey(product) {
  return clean(product.code || product.sku).toLowerCase() || clean(product.name).toLowerCase();
}

function normalizeProduct(raw, index) {
  raw = raw || {};
  const name = clean(raw.name || raw.product || raw.item, 160);
  const category = clean(raw.category || raw.group || 'Other', 100) || 'Other';
  const price = Number(raw.price != null ? raw.price : raw.sellingPrice);
  const cost = Number(raw.cost != null ? raw.cost : raw.costPrice);
  const stock = Number(raw.stock != null ? raw.stock : raw.quantity);
  const code = clean(raw.code || raw.sku || raw.barcode, 80);
  if (!name) throw new Error('Row ' + (index + 1) + ': product name is required.');
  if (!Number.isFinite(price) || price < 0) throw new Error('Row ' + (index + 1) + ': enter a valid selling price for ' + name + '.');
  return {
    id: clean(raw.id, 100) || 'product-' + Date.now().toString(36) + '-' + index,
    name, category, code,
    type: clean(raw.type || 'Product', 60),
    price, cost: Number.isFinite(cost) && cost >= 0 ? cost : 0,
    stock: Number.isFinite(stock) && stock >= 0 ? stock : 0,
    unit: clean(raw.unit || 'item', 50),
    supplier: clean(raw.supplier, 140),
    subcategory: clean(raw.subcategory, 100), description: clean(raw.description, 2000),
    reorderLevel: Math.max(0, Number(raw.reorderLevel || raw.reorder || 0) || 0),
    image: clean(raw.image, 700000), modifierIds: Array.isArray(raw.modifierIds)?raw.modifierIds:[], recipe: Array.isArray(raw.recipe)?raw.recipe:[], active: raw.active !== false
  };
}

async function loadWorkspace(db, uid, profile) {
  const ref = db.collection('users/' + uid + '/pos').doc('main');
  const snap = await ref.get();
  const data = snap.exists ? serialize(snap.data() || {}) : {};
  const payload = data.payload && typeof data.payload === 'object' ? data.payload : defaultWorkspace(uid, profile || {});
  return { ref, wrapper: data, payload };
}

async function handle(event) {
  if (event.httpMethod === 'OPTIONS') return { statusCode: 204, headers: headers(), body: '' };
  if (!['GET', 'POST'].includes(event.httpMethod)) return response(405, { ok: false, error: 'Method not allowed.' });
  try {
    const admin = appwriteAdmin();
    // ADMIN_EMAIL is the signed-in administrator; it stamps every `...By` field written below.
    const adminUser = await verifyAdmin(event);
    const ADMIN_EMAIL = adminUser.email;
    const db = admin.firestore();
    const body = event.httpMethod === 'POST' ? JSON.parse(event.body || '{}') : {};
    const params = event.queryStringParameters || {};
    const action = clean(body.action || params.action || 'list');
    // Everything that can change data is recorded in the admin audit log (read-only actions are not).
    if (!['list', 'get', 'listInvoices', 'getFounders', 'previewDeleteAccount'].includes(action)) await audit({ adminEmail: ADMIN_EMAIL, action, target: clean(body.userId || body.uid, 120) });

    if (action === 'list') {
      const baseReads = await Promise.all([
        readRows(db, 'users', 'createdAt', 1000),
        readRows(db, 'subscriptionPayments', 'receivedAtUtc', 1000)
      ]);
      const rows = baseReads[0].filter(function(row) { return isPosUser(row.data); });
      const paymentRows = baseReads[1].filter(function(row) { return String((row.data || {}).plan || '').toLowerCase() === 'pos'; });
      let authAvailable = true, authUsers = [];
      try {
        const authPage = await admin.auth().listUsers(1000);
        authUsers = authPage.users || [];
      } catch (error) {
        authAvailable = false;
        console.error('POS auth reconciliation unavailable:', error);
        log.error('auth reconciliation unavailable', error);
      }
      const authById = new Map(authUsers.map(function(user) { return [String(user.uid), user]; }));
      const authByEmail = new Map(authUsers.map(function(user) { return [clean(user.email).toLowerCase(), user]; }));
      const users = await Promise.all(rows.map(async function(row) {
        const workspace = await loadWorkspace(db, row.id, row.data).catch(function() { return { payload: {} }; });
        const payload = workspace.payload || {};
        const email = clean(row.data.email).toLowerCase();
        const authUser = authById.get(String(row.id)) || authByEmail.get(email) || null;
        return {
          id: row.id,
          // a profile created without contact details still shows the sign-in's name and email (BUG 015)
          name: row.data.name || row.data.displayName || (authUser && authUser.displayName) || '', email: row.data.email || (authUser && authUser.email) || '', phone: row.data.posMobile || row.data.mobile || row.data.phone || '',
          business: businessLabel(row.data, payload),
          product: row.data.product || 'pos', setupStatus: row.data.posSetupStatus || ((payload.products || []).length ? 'configured' : 'not-started'),
          businessType: clean((payload.settings || {}).businessType, 20), analytics: salesRollup(payload.sales, payload), apps: appsUsed(payload.settings), products: (payload.products || []).length, categories: (payload.categories || []).length,
          updatedAt: workspace.wrapper && workspace.wrapper.updatedAt || '', payment: paymentState(row.data), isTestAccount: accountStatus(row.data) === 'test', status: accountStatus(row.data), subscriptionType: clean(row.data.posBillingCycle) === 'annual' ? 'annual' : 'monthly', paused: row.data.posAccountPaused === true,
          authStatus: !authAvailable ? 'unavailable' : !authUser ? 'missing' : authUser.disabled ? 'disabled' : 'ready',
          authLastSignInAt: authUser && authUser.metadata && authUser.metadata.lastSignInTime || ''
        };
      }));
      const realIds = new Set(rows.filter(function(row){ return accountStatus(row.data) !== 'test'; }).map(function(row){ return String(row.id); }));
      const currentMonth = new Date().toISOString().slice(0, 7);
      const confirmed = paymentRows.filter(function(row){ const data=row.data||{}; return realIds.has(String(data.uid||'')) && ['paid','confirmed','verified'].includes(String(data.status||'').toLowerCase()) && String(data.verifiedAtUtc||data.receivedAtUtc||'').slice(0,7)===currentMonth; });
      const revenueThisMonth = confirmed.reduce(function(total,row){ const data=row.data||{}; return total+(Number(data.amountLkr)||((data.billingCycle==='annual')?62000:5500)); },0);
      const receipts = paymentRows.map(function(row){ const data=row.data||{}; return {id:row.id,uid:data.uid||'',email:data.email||'',businessName:data.businessName||'',billingCycle:data.billingCycle||'monthly',amountLkr:Number(data.amountLkr)||0,period:data.period||'',status:data.status||'receipt-submitted',receiptName:data.receiptName||'',receiptAvailable:!!data.receiptData,receivedAtUtc:data.receivedAtUtc||'',verifiedAtUtc:data.verifiedAtUtc||''}; });
      return response(200, { ok: true, users, receipts, stats: { realCustomers: realIds.size, testAccounts: rows.length-realIds.size, trialAccounts: users.filter(function(u){ return u.status === 'trial'; }).length, liveAccounts: users.filter(function(u){ return u.status === 'live'; }).length, revenueThisMonth, confirmedPaymentsThisMonth: confirmed.length, authAvailable, missingAuthAccounts: users.filter(function(user){ return user.authStatus === 'missing'; }).length, disabledAuthAccounts: users.filter(function(user){ return user.authStatus === 'disabled'; }).length } });
    }

    if (action === 'getFounders' || action === 'saveFounders') {
      const ref = db.collection('adminConfig').doc('subscriptionPlans');
      if (action === 'saveFounders') {
        const founders = cleanFounders(body.founders);
        await ref.set({ ownerUid: 'platform-admin', founders, updatedAtUtc: new Date().toISOString(), updatedBy: ADMIN_EMAIL }, { merge: true });
        return response(200, { ok: true, founders });
      }
      const snap = await ref.get();
      return response(200, { ok: true, founders: snap.exists ? cleanFounders((snap.data() || {}).founders) : [] });
    }

    // A new POS account made by the administrator: the sign-in, the profile and an empty POS with the business type already chosen.
    if (action === 'createAccount') {
      const values = cleanNewAccount(body);
      if (values.error) return response(400, { ok: false, error: values.error });
      let created;
      try {
        created = await lib.users().create({ userId: lib.newId().replace(/_/g, ''), email: values.email, password: values.password, name: values.name });
      } catch (error) {
        if (error && error.code === 409) return response(409, { ok: false, error: 'An account with this e-mail address already exists.' });
        throw error;
      }
      const newUid = created.$id;
      try {
        const built = buildNewAccount(values, newUid, ADMIN_EMAIL);
        await db.collection('users').doc(newUid).set(built.profile);
        const nowIso = new Date().toISOString();
        await db.collection('users/' + newUid + '/pos').doc('main').set({ ownerUid: newUid, payload: built.workspace, createdAt: nowIso, updatedAt: nowIso });
      } catch (error) {
        // nothing half-made is left behind: without the profile the sign-in is of no use, and the same e-mail can be tried again
        await db.collection('users').doc(newUid).delete().catch(function() {});
        await lib.users().delete(newUid).catch(function() {});
        throw error;
      }
      log.info('pos account created', { uid: newUid, businessType: values.businessType, passwordGenerated: values.generated });
      return response(200, { ok: true, account: { id: newUid, email: values.email, business: values.business, name: values.name }, password: values.generated ? values.password : '', generated: values.generated, ownerPin: '1234' });
    }

    const uid = clean(body.userId || params.userId, 100);
    if (!uid) return response(400, { ok: false, error: 'Select a POS customer.' });
    const profileSnap = await db.collection('users').doc(uid).get();
    if (!profileSnap.exists || !isPosUser(profileSnap.data() || {})) return response(404, { ok: false, error: 'POS customer not found.' });
    const profile = serialize(profileSnap.data() || {});
    const workspace = await loadWorkspace(db, uid, profile);

    if (action === 'get') return response(200, { ok: true, user: { id: uid, profile, payment: paymentState(profile) }, workspace: workspace.payload });

    if (action === 'markTest') {
      const test = body.test === true;
      await db.collection('users').doc(uid).set({ posIsTestAccount:test, posAccountStatus:test ? 'test' : (profile.posPaid === true ? 'live' : 'trial'), posTestAccountUpdatedAtUtc:new Date().toISOString(), posTestAccountUpdatedBy:ADMIN_EMAIL }, { merge:true });
      return response(200,{ok:true,test});
    }

    if (action === 'setAccountStatus') {
      const status = String(body.status || '').toLowerCase();
      if (!ACCOUNT_STATUSES.includes(status)) return response(400, { ok: false, error: 'Status must be trial, test or live.' });
      const now = new Date().toISOString();
      await db.collection('users').doc(uid).set(Object.assign({ posAccountStatus:status, posIsTestAccount:status === 'test', posAccountStatusUpdatedAtUtc:now, posAccountStatusUpdatedBy:ADMIN_EMAIL }, billingPatchForStatus(profile, status, now)), { merge:true });
      log.info('account status set', { uid, status });
      return response(200,{ok:true,status});
    }

    if (action === 'setSubscriptionType') {
      const type = String(body.subscriptionType || '').toLowerCase();
      if (!['monthly', 'annual'].includes(type)) return response(400, { ok: false, error: 'Subscription type must be monthly or annual.' });
      await db.collection('users').doc(uid).set({ posBillingCycle:type, posBillingCycleUpdatedAtUtc:new Date().toISOString(), posBillingCycleUpdatedBy:ADMIN_EMAIL }, { merge:true });
      log.info('subscription type set', { uid, type });
      return response(200,{ok:true,subscriptionType:type});
    }

    if (action === 'setAccess') {
      const paused = body.paused === true, now = new Date().toISOString();
      await db.collection('users').doc(uid).set({ posAccountPaused:paused, posSubscriptionStatus:paused?'paused':(profile.posPaid===true?'active':'trial'), posAccessUpdatedAtUtc:now, posAccessUpdatedBy:ADMIN_EMAIL }, { merge:true });
      return response(200,{ok:true,paused});
    }

    if (action === 'setInvoiceBilling') {
      // While invoice billing (invoices on the 10th, warnings, lock, auto pay) is tested, it runs only for the accounts that have it switched on here.
      const on = body.enabled === true;
      await lib.upsertDocument('users', uid, { posInvoiceBilling: on, posInvoiceBillingUpdatedAtUtc: new Date().toISOString(), posInvoiceBillingUpdatedBy: ADMIN_EMAIL, updatedAt: new Date().toISOString() }, true);
      if (on) await billing.ensure(lib, uid).catch(function(e) { log.warn('invoice run failed', { uid, status: e.statusCode }); });
      else await billing.recompute(lib, uid);
      log.info('invoice billing switched', { uid, on });
      return response(200, { ok: true, enabled: on });
    }

    if (action === 'confirmPayment') {
      const receiptId=clean(body.receiptId,240),cycle=body.billingCycle==='annual'?'annual':'monthly',now=new Date().toISOString(),amount=Number(body.amountLkr)|| (cycle==='annual'?62000:5500);
      if(!receiptId)return response(400,{ok:false,error:'Select a payment receipt.'});
      await db.collection('subscriptionPayments').doc(receiptId).set({status:'verified',verifiedAtUtc:now,verifiedBy:ADMIN_EMAIL,billingCycle:cycle,amountLkr:amount},{merge:true});
      await db.collection('users').doc(uid).set({posPaid:true,posAccountPaused:false,posSubscriptionStatus:'active',posAccountStatus:accountStatus(profile)==='test'?'test':'live',posBillingCycle:cycle,posPaymentVerifiedAtUtc:now,posNextPaymentDue:addBillingPeriod(now,cycle),posPaymentReminderStatus:'paid',updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      await billing.settleOldest(lib, uid, 'bank-transfer').catch(function(e){ log.warn('invoice not settled', { uid, status: e.statusCode }); });
      log.info('payment confirmed',{uid,receiptId,cycle});
      return response(200,{ok:true,nextPaymentDue:addBillingPeriod(now,cycle)});
    }

    if (action === 'recordPayment') {
      const cycle=body.billingCycle==='annual'?'annual':'monthly',now=new Date().toISOString(),amount=Number(body.amountLkr)||(cycle==='annual'?62000:5500),paymentId='pos-admin-'+uid+'-'+Date.now();
      await db.collection('subscriptionPayments').doc(paymentId).set({uid,email:profile.email||'',businessName:profile.posBusinessName||profile.bizName||'',plan:'pos',status:'verified',source:'admin-confirmed',billingCycle:cycle,amountLkr:amount,period:now.slice(0,7),receivedAtUtc:now,verifiedAtUtc:now,verifiedBy:ADMIN_EMAIL});
      const nextPaymentDue=addBillingPeriod(now,cycle);await db.collection('users').doc(uid).set({posPaid:true,posAccountPaused:false,posSubscriptionStatus:'active',posAccountStatus:accountStatus(profile)==='test'?'test':'live',posBillingCycle:cycle,posPaymentVerifiedAtUtc:now,posNextPaymentDue:nextPaymentDue,posPaymentReminderStatus:'paid',updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      await billing.settleOldest(lib, uid, 'admin').catch(function(e){ log.warn('invoice not settled', { uid, status: e.statusCode }); });
      log.info('payment recorded',{uid,paymentId,cycle});
      return response(200,{ok:true,nextPaymentDue,paymentId});
    }

    if (action === 'relief') {
      // Relief for a client: waive one invoice (their period is treated as paid), or move the lock date later by some days.
      const path = 'users/' + uid + '/posInvoices', now = new Date().toISOString();
      if (body.waive === true) {
        const row = await lib.getDocument(path, clean(body.invoiceId, 80));
        if (!row || row.data.status !== 'unpaid') return response(400, { ok: false, error: 'Choose an unpaid invoice to waive.' });
        await lib.upsertDocument(path, row.id, { status: 'waived', waivedAtUtc: now, waivedBy: ADMIN_EMAIL }, true);
        await billing.settle(lib, uid, row.data);
        log.info('invoice waived', { uid, invoice: row.id });
        return response(200, { ok: true });
      }
      const days = Math.floor(Number(body.days));
      if (!(days >= 1 && days <= 60)) return response(400, { ok: false, error: 'Choose between 1 and 60 days.' });
      const current = await billing.recompute(lib, uid);
      const until = new Date(Math.max(Date.parse(current.posBillingLockAt || '') || 0, Date.parse(now)) + days * 86400000).toISOString();
      await lib.upsertDocument('users', uid, { posBillingReliefUntil: until, posBillingReliefAtUtc: now, posBillingReliefBy: ADMIN_EMAIL }, true);
      const next = await billing.recompute(lib, uid);
      log.info('relief given', { uid, days });
      return response(200, { ok: true, lockAt: next.posBillingLockAt });
    }

    if (action === 'extendTrial') {
      const days = Math.floor(Number(body.days)), now = new Date().toISOString();
      if (!(days >= 1 && days <= 90)) return response(400, { ok: false, error: 'Choose between 1 and 90 days.' });
      if (accountStatus(profile) === 'live') return response(400, { ok: false, error: 'This account is already paid, so it has no trial to extend.' });
      const trialEnd = extendedTrialEnd(profile.posTrialEnd, days, Date.parse(now));
      await db.collection('users').doc(uid).set(Object.assign({ posTrialEnd: trialEnd, posPaid: false, posTrialExtendedAtUtc: now, posTrialExtendedBy: ADMIN_EMAIL }, profile.posAccountPaused === true ? {} : { posSubscriptionStatus: 'trial' }, accountStatus(profile) === 'test' ? {} : { posAccountStatus: 'trial' }), { merge: true });
      log.info('trial extended', { uid, days, trialEnd });
      return response(200, { ok: true, trialEnd });
    }

    if (action === 'billingReminder') {
      const channel=body.channel==='whatsapp'?'whatsapp':'email',now=new Date().toISOString();
      await db.collection('users').doc(uid).set({posPaymentReminderStatus:'sent',posPaymentReminderChannel:channel,posPaymentReminderAt:now,posPaymentReminderBy:ADMIN_EMAIL},{merge:true});
      return response(200,{ok:true,channel,at:now});
    }

    // A new password for the business sign-in. The sign-in is found by the account's own id, never by the profile's e-mail (the client can edit that).
    if (action === 'resetPassword') {
      if (clean(profile.email, 254).toLowerCase() === lib.ADMIN_EMAIL.toLowerCase() || profile.adminAccess === true || profile.role === 'platform_admin') return response(400, { ok: false, error: 'This is a platform administrator account. Its password cannot be reset here.' });
      const secret = cleanPassword(body.password);
      if (secret.error) return response(400, { ok: false, error: secret.error });
      let signIn;
      try {
        signIn = await lib.users().updatePassword(uid, secret.password);
      } catch (error) {
        if (error && error.code === 404) return response(404, { ok: false, error: 'This account has no sign-in, so there is no password to reset.' });
        if (error && error.code === 400) return response(400, { ok: false, error: 'This password was not accepted. Choose a different one.' });
        throw error;
      }
      // the password is already changed here: a failure now is reported next to it, so the administrator still gets the new password
      let signedOut = false;
      if (body.signOutDevices === true) signedOut = await lib.users().deleteSessions(uid).then(function() { return true; }, function(error) { log.error('sign-out after password reset failed', error, { uid }); return false; });
      log.info('pos account password reset', { uid, passwordGenerated: secret.generated, signedOut });
      return response(200, { ok: true, email: signIn.email, password: secret.generated ? secret.password : '', generated: secret.generated, signedOut });
    }

    if (action === 'previewDeleteAccount' || action === 'deleteAccount') {
      // Platform administrator accounts are never deleted from here.
      if (clean(profile.email, 254).toLowerCase() === lib.ADMIN_EMAIL.toLowerCase() || profile.adminAccess === true || profile.role === 'platform_admin') return response(400, { ok: false, error: 'This is a platform administrator account and cannot be deleted here.' });
      const purger = createPurger(realDeps(lib));
      const keepPayments = body.keepPayments === true;
      if (action === 'previewDeleteAccount') {
        const found = await purger.inventory(uid, { keepPayments });
        return response(200, { ok: true, check: { business: found.business, confirm: confirmWord(profile, workspace.payload), stores: found.stores, counts: found.counts, warnings: found.warnings, keepPayments } });
      }
      // Two separate confirmations (review, then final) plus the business name; the server checks all three.
      if (body.confirmedReview !== true || body.confirmedFinal !== true) return response(400, { ok: false, error: 'Both confirmations are required.' });
      if (String(body.confirmBusiness == null ? '' : body.confirmBusiness).trim() !== confirmWord(profile, workspace.payload)) return response(400, { ok: false, error: 'Business confirmation does not match. Type exactly: ' + confirmWord(profile, workspace.payload) });
      // restorable copy of the profile and workspace, kept before anything is deleted
      const backupId = 'pos-account-' + uid + '-' + Date.now();
      await db.collection('accountDeletionBackups').doc(backupId).set({ uid, deletedAtUtc: new Date().toISOString(), deletedBy: ADMIN_EMAIL, profile, workspace: workspace.payload, source: 'pos-admin' });
      const result = await purger.purge(uid, { keepPayments });
      log.info('pos account deleted', { uid, backupId, clean: result.clean, remaining: result.remaining, done: result.done });
      return response(200, { ok: true, result, backupId });
    }

    if (action === 'getReceipt') {
      const receiptId=clean(body.receiptId,240),snap=await db.collection('subscriptionPayments').doc(receiptId).get(),data=snap.exists?serialize(snap.data()||{}):{};
      if(String(data.uid||'')!==uid||!data.receiptData)return response(404,{ok:false,error:'Payment slip file is not available. Older slips were delivered by email only.'});
      return response(200,{ok:true,name:data.receiptName||'payment-slip',type:data.receiptType||'',data:data.receiptData});
    }

    if (action === 'addCategory') {
      const name=clean(body.name,100);if(!name)return response(400,{ok:false,error:'Category name is required.'});
      const categories=Array.from(new Set((workspace.payload.categories||[]).concat([name]))).sort(),payload=Object.assign({},workspace.payload,{categories});
      await workspace.ref.set({ownerUid:uid,payload,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      return response(200,{ok:true,categories:categories.length});
    }

    if (action === 'addProduct') {
      const item=normalizeProduct(body.product||{},0),before=Array.isArray(workspace.payload.products)?workspace.payload.products:[],match=productKey(item),products=before.filter(function(product){return productKey(product)!==match;});products.push(item);
      const categories=Array.from(new Set((workspace.payload.categories||[]).concat([item.category]))).sort(),payload=Object.assign({},workspace.payload,{products,categories});
      await workspace.ref.set({ownerUid:uid,payload,updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      return response(200,{ok:true,products:products.length,categories:categories.length});
    }

    if (action === 'deleteProduct') {
      const id=clean(body.productId,100),before=Array.isArray(workspace.payload.products)?workspace.payload.products:[],products=before.filter(function(item){return String(item.id)!==id;});
      if(products.length===before.length)return response(404,{ok:false,error:'Product not found.'});
      const deletedIds=Object.assign({},workspace.payload.deletedIds||{});deletedIds.products=Array.from(new Set([].concat(deletedIds.products||[],[id])));
      await workspace.ref.set({ownerUid:uid,payload:Object.assign({},workspace.payload,{products,deletedIds}),updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});
      return response(200,{ok:true,products:products.length});
    }

    if (action === 'renameCategory') {
      const oldName=clean(body.oldName,100),newName=clean(body.newName,100);if(!oldName||!newName)return response(400,{ok:false,error:'Both category names are required.'});
      const categories=Array.from(new Set((workspace.payload.categories||[]).map(function(name){return name===oldName?newName:name}))),products=(workspace.payload.products||[]).map(function(item){return item.category===oldName?Object.assign({},item,{category:newName}):item});
      await workspace.ref.set({ownerUid:uid,payload:Object.assign({},workspace.payload,{categories,products}),updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});return response(200,{ok:true});
    }

    if (action === 'deleteCategory') {
      const name=clean(body.name,100);if(!name)return response(400,{ok:false,error:'Category name is required.'});
      const fallback='Uncategorized',categories=(workspace.payload.categories||[]).filter(function(item){return item!==name;}),products=(workspace.payload.products||[]).map(function(item){return item.category===name?Object.assign({},item,{category:fallback}):item});if(products.some(function(item){return item.category===fallback})&&!categories.includes(fallback))categories.push(fallback);
      const deletedIds=Object.assign({},workspace.payload.deletedIds||{});deletedIds.categories=Array.from(new Set([].concat(deletedIds.categories||[],[name.toLowerCase()])));
      await workspace.ref.set({ownerUid:uid,payload:Object.assign({},workspace.payload,{categories,products,deletedIds}),updatedAt:admin.firestore.FieldValue.serverTimestamp()},{merge:true});return response(200,{ok:true});
    }

    if (action === 'saveCatalog') {
      const incoming = Array.isArray(body.products) ? body.products.map(normalizeProduct) : [];
      if (!incoming.length) return response(400, { ok: false, error: 'The import contains no valid products.' });
      const mode = ['replace', 'add'].includes(body.mode) ? body.mode : 'merge';
      const beforeProducts = Array.isArray(workspace.payload.products) ? workspace.payload.products : [];
      const beforeCategories = Array.isArray(workspace.payload.categories) ? workspace.payload.categories : [];
      const backupId = 'catalog-' + Date.now();
      log.info('catalog import', { uid, mode, incoming: incoming.length, before: beforeProducts.length, backupId });
      await db.collection('users/' + uid + '/posCatalogBackups').doc(backupId).set({ products: beforeProducts, categories: beforeCategories, createdAtUtc: new Date().toISOString(), createdBy: ADMIN_EMAIL });
      const stamp = new Date().toISOString();
      // every imported row is stamped, so the devices' own sync (last writer wins per row) takes the import
      incoming.forEach(function(item) { item.updatedAt = stamp; item.createdAt = item.createdAt || stamp; });
      let products = incoming, skipped = 0;
      if (mode === 'merge' || mode === 'add') {
        const merged = new Map(beforeProducts.map(function(item) { return [productKey(item), item]; }));
        incoming.forEach(function(item) {
          const known = merged.get(productKey(item));
          if (known && mode === 'add') { skipped++; return; }
          // an item already in the menu keeps its id (orders, recipes and modifiers point at it)
          merged.set(productKey(item), Object.assign({}, known || {}, item, known ? { id: known.id, createdAt: known.createdAt || item.createdAt } : {}));
        });
        products = Array.from(merged.values());
      }
      const categories = Array.from(new Set((mode !== 'replace' ? beforeCategories : []).concat(body.categories || [], products.map(function(item) { return item.category; })).map(function(item) { return clean(item, 100); }).filter(Boolean))).sort();
      const now = new Date().toISOString();
      const subcategories = Array.isArray(workspace.payload.subcategories) ? workspace.payload.subcategories.slice() : [];
      (Array.isArray(body.subcategories) ? body.subcategories : []).slice(0, 2000).forEach(function(sub, i) {
        const parent = clean(sub && sub.parent, 100), name = clean(sub && sub.name, 100);
        if (parent && name && !subcategories.some(function(x) { return x.parent === parent && x.name === name; })) subcategories.push({ id: 'sub-import-' + Date.now().toString(36) + '-' + i, parent: parent, name: name, updatedAt: now });
      });
      const payload = Object.assign({}, workspace.payload, { accountUid: uid, products, categories, subcategories });
      payload.supportAudit = Array.isArray(payload.supportAudit) ? payload.supportAudit : [];
      payload.supportAudit.unshift({ at: now, action: 'developer-catalog-import', details: mode + ' import: ' + incoming.length + ' items' + (skipped ? ' (' + skipped + ' skipped)' : ''), session: 'pos-admin' });
      await workspace.ref.set({ ownerUid: uid, payload, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAtUtc: now }, { merge: true });
      await db.collection('users').doc(uid).set({ posSetupStatus: clean(body.setupStatus || 'draft'), posCatalogUpdatedAtUtc: now, posCatalogUpdatedBy: ADMIN_EMAIL }, { merge: true });
      return response(200, { ok: true, products: products.length, categories: categories.length, imported: incoming.length - skipped, skipped: skipped, backupId });
    }

    if (action === 'saveConfig') {
      // Menu and shop configuration made in the admin portal's assist copy of this POS (see lib/config-merge.js). Sales, customers,
      // staff and stock levels are never touched.
      let cfg;
      try { cfg = configMerge.cleanConfig(body.config); } catch (error) { return response(400, { ok: false, error: error.message }); }
      const sum = configMerge.summarize(cfg);
      if (!sum.rows && !sum.deleted && !sum.categories && !sum.settings) return response(400, { ok: false, error: 'There is nothing to send.' });
      const now = new Date().toISOString(), before = workspace.payload || {};
      const backupId = 'config-' + Date.now();
      await db.collection('users/' + uid + '/posCatalogBackups').doc(backupId).set({ products: before.products || [], modifiers: before.modifiers || [], subcategories: before.subcategories || [], locations: before.locations || [], categories: before.categories || [], settings: before.settings || {}, createdAtUtc: now, createdBy: ADMIN_EMAIL, kind: 'assist-config' });
      const payload = configMerge.applyConfig(before, cfg, now);
      payload.supportAudit = (Array.isArray(payload.supportAudit) ? payload.supportAudit : []).slice();
      payload.supportAudit.unshift({ at: now, action: 'admin-assist-config', details: sum.rows + ' rows, ' + sum.deleted + ' removed, ' + sum.categories + ' categories, ' + sum.settings + ' settings', session: 'pos-admin' });
      await workspace.ref.set({ ownerUid: uid, payload, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAtUtc: now }, { merge: true });
      log.info('assist config saved', { uid, backupId, summary: sum });
      return response(200, { ok: true, backupId, summary: sum });
    }

    if (action === 'listInvoices') {
      const rows = await readRows(db, 'users/' + uid + '/posInvoices', 'createdAtUtc', 200);
      return response(200, { ok: true, invoices: rows.map(function(row) { return Object.assign({ id: row.id }, row.data); }) });
    }

    if (action === 'saveInvoice') {
      // Subscription invoices raised by the administrator (tier price + add-on features or a fixed-amount exception).
      const inv = body.invoice && typeof body.invoice === 'object' ? body.invoice : {};
      const now = new Date().toISOString();
      const lines = (Array.isArray(inv.lines) ? inv.lines : []).slice(0, 50).map(function(l) {
        const qty = Number(l.qty) || 1, price = Number(l.price) || 0;
        return { desc: clean(l.desc, 200), qty: qty, price: price, total: Math.round(qty * price * 100) / 100 };
      });
      if (!lines.length) return response(400, { ok: false, error: 'An invoice needs at least one line.' });
      const amount = lines.reduce(function(t, l) { return t + l.total; }, 0);
      const number = clean(inv.number, 40) || ('INV-POS-' + Date.now().toString().slice(-8));
      const doc = {
        number: number, uid: uid, createdAtUtc: now, createdBy: ADMIN_EMAIL,
        tier: clean(inv.tier, 40), period: clean(inv.period, 40), exception: inv.exception === true,
        note: clean(inv.note, 500), dueDate: clean(inv.dueDate, 40), currency: 'LKR',
        lines: lines, amount: amount, status: clean(inv.status, 20) || 'unpaid',
        emailedTo: inv.emailedTo ? clean(inv.emailedTo, 200) : '', emailedAtUtc: inv.emailedTo ? now : ''
      };
      if (inv.tax && typeof inv.tax === 'object') doc.tax = { enabled: inv.tax.enabled === true, rate: clampNum(inv.tax.rate, 0, 100), amount: clampNum(inv.tax.amount, 0, 1e12) };
      if (inv.extras && typeof inv.extras === 'object') doc.extras = { description: clean(inv.extras.description, 200), amount: clampNum(inv.extras.amount, 0, 1e12) };
      const prev = await lib.getDocument('users/' + uid + '/posInvoices', number).catch(function() { return null; });
      const becamePaid = doc.status === 'paid' && !(prev && prev.data && prev.data.status === 'paid');
      if (becamePaid) { doc.paidAtUtc = now; doc.paidBy = 'admin'; }
      await db.collection('users/' + uid + '/posInvoices').doc(number).set(doc, { merge: true });
      // paying an invoice moves the paid-through date to the end of its period; any save refreshes the POS warning and lock date
      await (becamePaid ? billing.settle(lib, uid, Object.assign({}, prev && prev.data, doc)) : billing.recompute(lib, uid)).catch(function(e) { log.warn('billing state not refreshed', { uid, status: e.statusCode }); });
      return response(200, { ok: true, invoice: doc });
    }

    if (action === 'saveSettings') {
      // Admin dashboard: feature switches (business + per location) and the first-login welcome message.
      // Written with per-key timestamps so the POS cloud merge accepts them as the newest value.
      const incoming = body.settings && typeof body.settings === 'object' ? body.settings : {};
      // an unknown business type used to be dropped silently while the portal said it was saved
      if (Object.prototype.hasOwnProperty.call(incoming, 'businessType') && SETTING_SANITIZERS.businessType(incoming.businessType) === undefined) return response(400, { ok: false, error: 'That business type is not supported.' });
      const allowedKeys = ['features', 'locationFeatures', 'welcome', 'plan'].concat(Object.keys(SETTING_SANITIZERS));
      const now = new Date().toISOString();
      const payload = Object.assign({}, workspace.payload);
      payload.settings = Object.assign({}, payload.settings);
      payload.syncMeta = Object.assign({}, payload.syncMeta);
      payload.syncMeta.settings = Object.assign({}, payload.syncMeta.settings);
      const changed = [];
      allowedKeys.forEach(function(key) {
        if (!Object.prototype.hasOwnProperty.call(incoming, key)) return;
        const value = incoming[key];
        const sanitize = SETTING_SANITIZERS[key];
        if (sanitize) {
          const clean2 = sanitize(value);
          if (clean2 === undefined) return;
          payload.settings[key] = clean2;
        } else {
          if (value === null || typeof value !== 'object' || Array.isArray(value)) return;
          payload.settings[key] = JSON.parse(JSON.stringify(value));
        }
        payload.syncMeta.settings[key] = now;
        changed.push(key);
      });
      if (!changed.length) return response(400, { ok: false, error: 'Nothing to save.' });
      payload.syncMeta.updatedAt = now;
      payload.supportAudit = Array.isArray(payload.supportAudit) ? payload.supportAudit : [];
      payload.supportAudit.unshift({ id: 'sa' + Date.now(), at: now, action: 'admin-settings', details: clean(body.summary || changed.join(', '), 400), userId: ADMIN_EMAIL, session: 'pos-admin' });
      await workspace.ref.set({ ownerUid: uid, payload, updatedAt: admin.firestore.FieldValue.serverTimestamp(), updatedAtUtc: now }, { merge: true });
      log.info('admin settings saved', { uid, keys: changed });
      return response(200, { ok: true, saved: changed });
    }

    if (action === 'setSetupStatus') {
      const status = ['draft', 'ready', 'approved'].includes(body.status) ? body.status : 'draft';
      await db.collection('users').doc(uid).set({ posSetupStatus: status, posCatalogUpdatedAtUtc: new Date().toISOString(), posCatalogUpdatedBy: ADMIN_EMAIL }, { merge: true });
      return response(200, { ok: true, status });
    }

    return response(400, { ok: false, error: 'Unknown POS admin action.' });
  } catch (error) {
    log.error('pos-admin action threw', error);
    return response(error.statusCode || 500, { ok: false, error: error.message || 'POS admin request failed.' });
  }
}

// Single place that records every request outcome (action, status, duration). Only the action
// name is read from the body/query here; payloads are never logged.
exports._cleanSubscription = cleanSubscription;
exports._accountStatus = accountStatus;
exports._billingPatchForStatus = billingPatchForStatus;
exports._extendedTrialEnd = extendedTrialEnd;
exports._cleanFounders = cleanFounders;
exports.handler = async function(event) {
  const started = Date.now();
  let action = '', acceptGz = false;
  try { acceptGz = JSON.parse(event.body || '{}').acceptGz === true; action = clean((JSON.parse(event.body || '{}').action) || (event.queryStringParameters || {}).action || 'list', 40); } catch (_) { /* logging only */ }
  const res = await handle(event);
  const ctx = { action, status: res.statusCode, ms: Date.now() - started };
  if (res.statusCode === 401 || res.statusCode === 403) log.warn('pos-admin request denied', ctx);
  else if (res.statusCode >= 500) log.error('pos-admin request failed', ctx);
  else log.info('pos-admin request', ctx);
  return packResponse(res, acceptGz);
};
