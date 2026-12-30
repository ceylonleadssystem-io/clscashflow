'use strict';

// The readable copy of every business' POS data: normal tables with one column per value, to look at and export in the Appwrite console
// (database `pos_readable`). The POS never reads or writes these tables. Its own data stays the document users/{uid}/pos/main; a scheduled
// job (netlify/functions/readable-copy-scheduled.js) copies what changed into them, see netlify/lib/readable-copy.js.
//
// TABLES is the only definition: scripts/setup-readable-db.mjs creates the columns from it and rowsOf() fills them. After adding a column,
// run the setup script again before deploying. Never add staff PINs, the owner's sign-in or settings here.
const crypto = require('crypto');

const num = 'number'; // a plain number is the length of a text column
const BASE = { business: 200 };
const TAIL = { businessId: 64, sourceId: 80 }; // sourceId: the row's id in the POS

const TABLES = {
  businesses: { name: 'Businesses', columns: { business: 200, type: 60, lastCopied: 20, products: num, customers: num, sales: num, businessId: 64, sourceStamp: 40 } },
  sales: { name: 'Sales', columns: { ...BASE, date: 10, time: 5, receipt: 60, status: 30, customer: 200, customerPhone: 40, payment: 60, paymentDetails: 300, items: num, itemsTotal: num, discount: num, serviceCharge: num, tax: num, originalTotal: num, refunded: num, total: num, cost: num, profit: num, channel: 60, reference: 120, staff: 120, location: 120, reason: 300, ...TAIL } },
  sale_items: { name: 'Sale items', columns: { ...BASE, date: 10, time: 5, receipt: 60, saleStatus: 30, item: 300, code: 80, category: 120, options: 500, quantity: num, price: num, lineTotal: num, cost: num, location: 120, ...TAIL } },
  orders: { name: 'Orders', columns: { ...BASE, date: 10, orderNumber: 60, reference: 120, status: 30, channel: 60, opened: 16, closed: 16, items: 2000, total: num, staff: 120, location: 120, ...TAIL } },
  products: { name: 'Products', columns: { ...BASE, product: 300, type: 40, code: 80, barcode: 80, category: 120, subcategory: 120, price: num, cost: num, supplier: 200, added: 16, ...TAIL } },
  stock: { name: 'Stock', columns: { ...BASE, item: 300, sku: 80, type: 60, location: 120, quantity: num, unit: 40, reorderLevel: num, cost: num, supplier: 200, ...TAIL } },
  stock_movements: { name: 'Stock movements', columns: { ...BASE, date: 10, time: 5, item: 300, change: num, balance: num, reason: 200, note: 300, staff: 120, location: 120, ...TAIL } },
  customers: { name: 'Customers', columns: { ...BASE, customer: 200, phone: 40, email: 320, type: 40, company: 200, address: 500, birthday: 20, notes: 1000, added: 16, ...TAIL } },
  staff_hours: { name: 'Staff hours', columns: { ...BASE, date: 10, staff: 120, clockIn: 16, clockOut: 16, breakMinutes: num, hoursWorked: num, location: 120, ...TAIL } },
  cash_shifts: { name: 'Cash shifts', columns: { ...BASE, date: 10, staff: 120, status: 30, opened: 16, closed: 16, openingCash: num, cashSales: num, expectedCash: num, countedCash: num, difference: num, location: 120, ...TAIL } }
};

const list = function(value) { return (Array.isArray(value) ? value : []).filter(function(x) { return x && typeof x === 'object'; }); };
const sum = function(items, fn) { return items.reduce(function(a, x) { return a + (Number(fn(x)) || 0); }, 0); };
const lineTotal = function(l) { return (Number(l.price) || 0) * (Number(l.qty) || 0); };
// Sri Lanka time, written so that it sorts and filters as text: 2026-12-22 19:45
function local(value) {
  const t = Date.parse(value || '');
  return Number.isFinite(t) ? new Date(t + 330 * 60000).toISOString().slice(0, 16).replace('T', ' ') : '';
}
const minutes = function(from, to) { const m = (Date.parse(to || '') - Date.parse(from || '')) / 60000; return m > 0 ? m : 0; };

function rowId(uid, table, id) { return crypto.createHash('sha256').update([uid, table, id].join('\0')).digest('hex').slice(0, 28); }

function cell(type, value) {
  if (type === num) { const n = value === '' || value == null ? NaN : Number(value); return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : null; }
  const text = String(value == null ? '' : value);
  // cut by whole characters, so an emoji or a Sinhala letter pair is not broken in half
  return text.length > type ? Array.from(text).slice(0, type).join('') : text;
}
// Every column is always set, so a value that was removed in the POS is emptied here too.
function makeRow(table, id, values) {
  const row = { $id: id };
  for (const [key, type] of Object.entries(TABLES[table].columns)) row[key] = cell(type, values[key]);
  return row;
}

// { table: [rows] } of one business.
function rowsOf(uid, payload) {
  payload = payload || {};
  const settings = payload.settings || {};
  const names = function(items) { return new Map(list(items).map(function(x) { return [String(x.id), x.name || '']; })); };
  const users = names(payload.users), places = names(payload.locations);
  const staff = function(id) { return users.get(String(id || '')) || ''; };
  const place = function(id, fallback) { return places.get(String(id || '')) || fallback || ''; };
  const business = settings.business || '';
  const out = {};
  Object.keys(TABLES).forEach(function(t) { if (t !== 'businesses') out[t] = new Map(); });
  const add = function(table, sourceId, values) {
    const id = rowId(uid, table, sourceId);
    out[table].set(id, makeRow(table, id, Object.assign({ business, businessId: uid, sourceId }, values)));
  };
  const at = function(value) { const t = local(value); return { date: t.slice(0, 10), time: t.slice(11) }; };

  for (const s of list(payload.sales)) {
    // discount, service charge and tax are stored as lines of the sale: here they are columns of the sale instead
    const lines = list(s.lines), extra = function(l) { return l.isDiscount || l.isServiceCharge || l.code === 'TAX'; };
    const goods = lines.filter(function(l) { return !extra(l); });
    const when = at(s.createdAt || s.date), where = place(s.locationId, s.locationName), id = String(s.id || s.receipt || '');
    if (!id) continue;
    add('sales', id, {
      ...when, receipt: s.receipt, status: s.status, customer: s.customerName, customerPhone: s.customerPhone, payment: s.payment,
      paymentDetails: list(s.payments).map(function(p) { return p.method + ' ' + (cell(num, p.amount) || 0); }).join(', '),
      items: sum(goods, function(l) { return l.qty; }), itemsTotal: sum(goods, lineTotal),
      discount: -sum(lines.filter(function(l) { return l.isDiscount; }), lineTotal) || 0,
      tax: sum(lines.filter(function(l) { return l.code === 'TAX' && !l.isDiscount; }), lineTotal),
      serviceCharge: sum(lines.filter(function(l) { return l.isServiceCharge && !l.isDiscount && l.code !== 'TAX'; }), lineTotal),
      originalTotal: s.originalTotal == null ? s.total : s.originalTotal, refunded: sum(list(s.refunds), function(r) { return r.amount; }),
      total: s.total, cost: s.cost, profit: s.profit, channel: s.orderChannel, reference: s.orderReference, staff: staff(s.staffId), location: where,
      reason: s.voidReason || s.refundReason
    });
    lines.forEach(function(l, i) {
      if (extra(l)) return;
      add('sale_items', id + ':' + i, {
        ...when, receipt: s.receipt, saleStatus: s.status, item: l.name, code: l.code, category: l.category,
        options: list(l.modifiers).map(function(m) { return m.optionName || m.name || ''; }).filter(Boolean).join(', '),
        quantity: l.qty, price: l.price, lineTotal: lineTotal(l), cost: (Number(l.cost) || 0) * (Number(l.qty) || 0), location: where
      });
    });
  }
  for (const o of list(payload.openOrders)) {
    const opened = o.openedAt || o.createdAt, lines = list(o.lines);
    add('orders', o.id, {
      date: at(opened).date, orderNumber: o.orderNumber, reference: o.orderReference, status: o.status, channel: o.orderChannel, opened: local(opened), closed: local(o.closedAt || o.voidedAt),
      items: lines.map(function(l) { return (Number(l.qty) || 0) + ' x ' + (l.name || ''); }).join(', '), total: sum(lines, lineTotal), staff: staff(o.staffId), location: place(o.locationId)
    });
  }
  for (const p of list(payload.products)) add('products', p.id, { product: p.name, type: p.type, code: p.code, barcode: p.barcode, category: p.category, subcategory: p.subcategory, price: p.price, cost: p.cost, supplier: p.supplier, added: local(p.createdAt) });
  for (const i of list(payload.inventory)) {
    const base = { item: i.name, sku: i.sku, type: i.type, unit: i.unit, reorderLevel: i.reorder, cost: i.cost, supplier: i.supplier };
    const perPlace = Object.entries(i.locationQuantities || {});
    if (!perPlace.length) add('stock', i.id, { ...base, quantity: i.qty });
    for (const [loc, quantity] of perPlace) add('stock', i.id + ':' + loc, { ...base, quantity, location: place(loc) });
  }
  for (const m of list(payload.stockMovements)) add('stock_movements', m.id, { ...at(m.at), item: m.itemName, change: m.change, balance: m.balance, reason: m.reason, note: m.note, staff: staff(m.userId), location: place(m.locationId) });
  for (const c of list(payload.customers)) add('customers', c.id, { customer: c.name, phone: c.phone, email: c.email, type: c.type, company: c.company, address: c.address, birthday: c.birthday, notes: c.notes, added: local(c.createdAt) });
  for (const t of list(payload.timeEntries)) {
    const pause = sum(list(t.breaks), function(b) { return minutes(b.start, b.end || t.clockOut); });
    add('staff_hours', t.id, { date: at(t.clockIn).date, staff: staff(t.userId), clockIn: local(t.clockIn), clockOut: local(t.clockOut), breakMinutes: Math.round(pause), hoursWorked: t.clockOut ? Math.round((minutes(t.clockIn, t.clockOut) - pause) / 0.6) / 100 : null, location: place(t.locationId) });
  }
  for (const c of list(payload.cashShifts)) add('cash_shifts', c.id, { date: at(c.openedAt).date, staff: staff(c.userId), status: c.status, opened: local(c.openedAt), closed: local(c.closedAt), openingCash: c.openingCash, cashSales: c.netCashSales, expectedCash: c.expectedCash, countedCash: c.actualCash, difference: c.variance, location: place(c.locationId) });

  return Object.fromEntries(Object.entries(out).map(function(e) { return [e[0], [...e[1].values()]]; }));
}

function businessRow(uid, payload, sourceStamp, now) {
  const s = (payload || {}).settings || {}, count = function(k) { return list((payload || {})[k]).length; };
  return makeRow('businesses', rowId(uid, 'businesses', uid), { business: s.business, type: s.businessType, lastCopied: sourceStamp ? local(new Date(now).toISOString()) : '', products: count('products'), customers: count('customers'), sales: count('sales'), businessId: uid, sourceStamp });
}

module.exports = { TABLES, rowsOf, businessRow, rowId, local };
