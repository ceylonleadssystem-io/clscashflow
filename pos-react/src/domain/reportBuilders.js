/**
 * Report builders (pure): one function per report in the Reports catalogue. Each takes the same context and returns
 * { cols, rows, totals?, cards?, note?, chart? } for the report page, CSV and PDF:
 *   cols   [{ key, label, type: "text"|"num"|"money"|"pct"|"hours"|"time" }]
 *   rows   [{ [col.key]: value }]  (raw numbers; the page formats them)
 *   cards  [{ label, value, type, tip, tone }]  summary cards using the shared metric definitions below
 *   note   what the report cannot show yet (a field the POS does not record), shown above the table
 * Every money figure comes from `saleFigures`, so Dashboard, Sales and Multi-Location totals always agree.
 */
import { discountLabel } from "./discounts";
import { salesCategoryNameOf } from "./menuAdmin";
import { readAudit } from "./timesheetEdit";
import { isActiveSale } from "./sales";
import { refundRows, voidRows } from "./salesLog";
import { userName } from "./names";
import { bucketHours, payCost, payrollDays, payrollHours } from "./payroll";
import { defaultsFor } from "./systemOptions";
import { ONLINE_CHANNELS } from "../config/constants";
import { PURCHASING } from "./purchasingReports";

const day = (iso) => String(iso || "").slice(0, 10);
const inRange = (d, r) => d >= r.from && d <= r.to;
const inLocation = (x, locationId) => !locationId || locationId === "all" || !x.locationId || x.locationId === locationId;
const hoursOf = (ms) => ms / 3600000;
const pct = (a, b) => (b ? (a / b) * 100 : 0);

// ------------------------------------------------------------------ metrics --
/**
 * Global metric dictionary for one sale. item_sales = lines before discounts; discounts_comps = discount lines; refunds = refunded
 * amounts; net_sales = item_sales - (discounts + refunds); gross_sales = net_sales + tax; tips = service charge;
 * total_sales = gross_sales + tips + fees. Tax is the sale's tax lines (code TAX); the POS records no card fee or guest count: fees are 0 and guests default to 1.
 */
export function saleFigures(s) {
	let item = 0;
	let disc = 0;
	let service = 0;
	let tax = 0;
	for (const l of s.lines || []) {
		const v = (+l.price || 0) * (+l.qty || 0);
		if (l.isDiscount) disc += -v;
		else if (l.code === "TAX") tax += v;
		else if (l.isServiceCharge) service += v;
		else item += v;
	}
	const refundsPaid = (s.refunds || []).reduce((a, r) => a + (+r.amount || 0), 0);
	// a refund returns the tax with the items, so the tax share of it comes off the tax, not off net sales
	const taxShare = tax && s.originalTotal ? Math.min(1, tax / s.originalTotal) : 0;
	const refunds = refundsPaid * (1 - taxShare);
	tax -= refundsPaid * taxShare;
	const net = item - disc - refunds;
	return { item, disc, refunds, net, tax, gross: net + tax, tips: service, fees: 0, total: net + tax + service, orders: 1, guests: +s.guests || 1 };
}

const ZERO = () => ({ item: 0, disc: 0, refunds: 0, net: 0, tax: 0, gross: 0, tips: 0, fees: 0, total: 0, orders: 0, guests: 0 });
export function sumFigures(list) {
	const t = ZERO();
	for (const s of list) {
		const f = saleFigures(s);
		for (const k of Object.keys(t)) t[k] += f[k];
	}
	return t;
}

const TIPS = {
	item_sales: "Revenue from items before discounts or refunds",
	discounts: "Percentage and fixed discounts, free items and rewards (shown as a negative)",
	refunds: "Total amount refunded (shown as a negative)",
	net_sales: "Item Sales − (Discounts & Comps + Refunds)",
	tax: "Tax added to the sale (Settings, Menu Admin, Taxes).",
	gross_sales: "Net Sales + Tax",
	tips: "Tips and service charges",
	fees: "Extra, card and online fees. This POS does not record fees yet.",
	total_sales: "Gross Sales + Tips + Fee",
	avg_order: "Net Sales ÷ Total Order Count",
	avg_guest: "Net Sales ÷ Total Guest Count (1 guest per order unless a count is entered)",
	avg_guests_order: "Total Guest Count ÷ Total Order Count",
};
const money = (label, value, tip, tone) => ({ label, value, type: "money", tip, tone });
const num = (label, value, tip) => ({ label, value, type: "num", tip });

/** Summary cards for a set of sales (the Sales › Overview cards). */
export function metricCards(list) {
	const t = sumFigures(list);
	return [
		money("Item Sales", t.item, TIPS.item_sales),
		money("Discounts & Comps", -t.disc, TIPS.discounts, "neg"),
		money("Refunds", -t.refunds, TIPS.refunds, "neg"),
		money("Net Sales", t.net, TIPS.net_sales),
		money("Tax", t.tax, TIPS.tax),
		money("Gross Sales", t.gross, TIPS.gross_sales),
		money("Tips", t.tips, TIPS.tips),
		money("Fee", t.fees, TIPS.fees),
		money("Total Sales", t.total, TIPS.total_sales),
		money("Avg / Order", t.orders ? t.net / t.orders : 0, TIPS.avg_order),
		money("Avg / Guest", t.guests ? t.net / t.guests : 0, TIPS.avg_guest),
		num("Avg Guests / Order", t.orders ? t.guests / t.orders : 0, TIPS.avg_guests_order),
		num("Total Order Count", t.orders, "Orders processed, excluding voided orders"),
		num("Total Guest Count", t.guests, "Guests served; 1 per order when no count is entered"),
	];
}

// ------------------------------------------------------------------ helpers --
const C = {
	text: (key, label) => ({ key, label, type: "text" }),
	num: (key, label) => ({ key, label, type: "num" }),
	money: (key, label) => ({ key, label, type: "money" }),
	pct: (key, label) => ({ key, label, type: "pct" }),
	hours: (key, label) => ({ key, label, type: "hours" }),
	time: (key, label) => ({ key, label, type: "time" }),
};
const unavailable = (cols, note) => ({ cols, rows: [], note });

const activeSales = (ctx) => ctx.sales.filter((s) => isActiveSale(s) && inRange(s.date, ctx.range));
const orderTypeOf = (s) => s.orderChannel || "Retail";
const staffName = (ctx, id) => userName(ctx.users, id, "Unknown");

/** Group sales by `keyOf`; rows carry the shared figures plus the group name. */
function groupSales(list, keyOf) {
	const groups = new Map();
	for (const s of list) {
		const k = keyOf(s) || "Unassigned";
		const g = groups.get(k) || { name: k, sales: [] };
		g.sales.push(s);
		groups.set(k, g);
	}
	return [...groups.values()].map((g) => ({ name: g.name, ...sumFigures(g.sales) }));
}
const totalsRow = (rows, keys) => Object.fromEntries(keys.map((k) => [k, rows.reduce((a, r) => a + (+r[k] || 0), 0)]));

/** Payment shares of a sale: split payments one by one, otherwise the whole total on the single payment method. */
function paymentsOf(s) {
	const f = saleFigures(s);
	const parts = Array.isArray(s.payments) && s.payments.length ? s.payments : null;
	return parts ? parts.map((p) => ({ method: p.method || "Other", amount: +p.amount || 0 })) : [{ method: s.payment || "Other", amount: f.total }];
}

/** Chargeable lines of the sales in range, with the quantity left after refunds and the line's share of the sale's discount. */
function itemLines(ctx) {
	const out = [];
	for (const s of activeSales(ctx)) {
		const refunded = {};
		(s.refunds || []).forEach((r) => (r.lines || []).forEach((l) => (refunded[l.lineIndex] = (refunded[l.lineIndex] || 0) + l.qty)));
		const f = saleFigures(s);
		const rate = f.item ? (f.item - f.disc) / f.item : 1;
		(s.lines || []).forEach((l, i) => {
			if (l.isDiscount || l.isServiceCharge) return;
			const qty = Math.max(0, (+l.qty || 0) - (refunded[i] || 0));
			if (!qty) return;
			const gross = (+l.price || 0) * qty;
			out.push({ sale: s, line: l, qty, gross, discount: gross * (1 - rate), net: gross * rate });
		});
	}
	return out;
}

// -------------------------------------------------------------------- sales --
const SALES = {
	overview(ctx) {
		const list = activeSales(ctx);
		const rows = groupSales(list, (s) => s.date).sort((a, b) => a.name.localeCompare(b.name)).map((r) => ({ date: r.name, orders: r.orders, item: r.item, disc: -r.disc, refunds: -r.refunds, net: r.net, tax: r.tax, gross: r.gross, tips: r.tips, total: r.total }));
		return {
			cards: metricCards(list),
			cols: [C.text("date", "Date"), C.num("orders", "Orders"), C.money("item", "Item Sales"), C.money("disc", "Discounts & Comps"), C.money("refunds", "Refunds"), C.money("net", "Net Sales"), C.money("tax", "Tax"), C.money("gross", "Gross Sales"), C.money("tips", "Tips"), C.money("total", "Total Sales")],
			rows,
			totals: totalsRow(rows, ["orders", "item", "disc", "refunds", "net", "tax", "gross", "tips", "total"]),
			chart: { label: "date", value: "net" },
			note: "Tax, card fees and guest counts are not recorded by this POS yet: Tax and Fee show 0 and each order counts as one guest.",
		};
	},
	"payment-type"(ctx) {
		const map = new Map();
		for (const s of activeSales(ctx)) for (const p of paymentsOf(s)) {
			const g = map.get(p.method) || { name: p.method, group: /card|visa|master|amex/i.test(p.method) ? "Card" : "Non-Card", qty: 0, total: 0 };
			g.qty += 1;
			g.total += p.amount;
			map.set(p.method, g);
		}
		const rows = [...map.values()].sort((a, b) => b.total - a.total);
		return { cols: [C.text("group", "Group"), C.text("name", "Name"), C.num("qty", "Quantity (#)"), C.money("total", "Total Sales")], rows, totals: totalsRow(rows, ["qty", "total"]), chart: { label: "name", value: "total" }, note: "Card-present and card-not-present are not told apart by this POS: card payments are grouped as Card." };
	},
	"order-type"(ctx) {
		const rows = groupSales(activeSales(ctx), orderTypeOf).map((r) => ({ name: r.name, qty: r.orders, avg: r.orders ? r.net / r.orders : 0, net: r.net })).sort((a, b) => b.net - a.net);
		const t = totalsRow(rows, ["qty", "net"]);
		return { cols: [C.text("name", "Name"), C.num("qty", "Quantity (#)"), C.money("avg", "Avg Ticket"), C.money("net", "Total Net Sales")], rows, totals: { ...t, avg: t.qty ? t.net / t.qty : 0 }, chart: { label: "name", value: "net" } };
	},
	employee(ctx) {
		const rows = groupSales(activeSales(ctx), (s) => staffName(ctx, s.staffId)).map((r) => ({ name: r.name, qty: r.orders, avg: r.orders ? r.net / r.orders : 0, guests: r.guests, avgGuest: r.guests ? r.net / r.guests : 0, guestsOrder: r.orders ? r.guests / r.orders : 0, net: r.net })).sort((a, b) => b.net - a.net);
		const t = totalsRow(rows, ["qty", "guests", "net"]);
		return { cols: [C.text("name", "Name"), C.num("qty", "Quantity (#)"), C.money("avg", "Avg / Order"), C.num("guests", "Guest (#)"), C.money("avgGuest", "Avg / Guest"), C.num("guestsOrder", "Avg Guests / Order"), C.money("net", "Total Net Sales")], rows, totals: { ...t, avg: t.qty ? t.net / t.qty : 0, avgGuest: t.guests ? t.net / t.guests : 0, guestsOrder: t.qty ? t.guests / t.qty : 0 }, chart: { label: "name", value: "net" } };
	},
	register(ctx) {
		const label = (s) => {
			const shift = ctx.cashShifts.find((x) => x.id === s.cashShiftId);
			return shift ? staffName(ctx, shift.userId) + " · opened " + day(shift.openedAt) : "No register";
		};
		const rows = groupSales(activeSales(ctx), label).map((r) => ({ name: r.name, qty: r.orders, net: r.net })).sort((a, b) => b.net - a.net);
		return { cols: [C.text("name", "Name"), C.num("qty", "Quantity (#)"), C.money("net", "Total Net Sales")], rows, totals: totalsRow(rows, ["qty", "net"]), chart: { label: "name", value: "net" } };
	},
	zone: () => unavailable([C.text("name", "Name"), C.num("qty", "Quantity (#)"), C.money("net", "Total Net Sales")], "Zones (floor areas) are not recorded on sales yet, so this report has no data."),
	"revenue-center": () => unavailable([C.text("name", "Revenue Center"), C.money("net", "Sales"), C.money("tax", "Tax"), C.num("qty", "Order (#)"), C.num("guests", "Guest (#)"), C.money("disc", "Discounts/Comps")], "Revenue centers and day parts are not configured in this POS yet, so this report has no data."),
	discounts(ctx) {
		const map = new Map();
		for (const s of activeSales(ctx)) for (const l of s.lines || []) if (l.isDiscount) {
			const name = s.discount?.reason || s.discount?.label || l.name || "Discount";
			const g = map.get(name) || { name, count: 0, amount: 0 };
			g.count += 1;
			g.amount += -(+l.price || 0) * (+l.qty || 0);
			map.set(name, g);
		}
		const all = [...map.values()].sort((a, b) => b.amount - a.amount);
		const sum = all.reduce((a, r) => a + r.amount, 0);
		const rows = all.map((r) => ({ ...r, share: pct(r.amount, sum) }));
		return { cols: [C.text("name", "Discount Reasons"), C.num("count", "Count (#)"), C.money("amount", "Discount"), C.pct("share", "% Disc")], rows, totals: { count: rows.reduce((a, r) => a + r.count, 0), amount: sum, share: rows.length ? 100 : 0 }, chart: { label: "name", value: "amount" } };
	},
	"online-orders"(ctx) {
		const all = activeSales(ctx);
		const list = all.filter((s) => ONLINE_CHANNELS.includes(s.orderChannel));
		const rows = list
			.map((s) => {
				const f = saleFigures(s);
				const who = String(s.orderReference || "").split(" · ").slice(1).join(" · "); // the open order's reference is "Shopify #1001 · name · phone"
				return { date: s.date, store: s.orderChannel, order: s.platformOrderId || "", receipt: s.receipt || s.orderNumber || "", customer: who, items: (s.lines || []).filter((l) => !l.isDiscount && l.code !== "TAX" && !l.isServiceCharge).reduce((a, l) => a + (+l.qty || 0), 0), net: f.net, tax: f.tax, total: f.total, payment: s.payment || "" };
			})
			.sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.receipt).localeCompare(String(a.receipt)));
		const t = totalsRow(rows, ["items", "net", "tax", "total"]);
		const allNet = sumFigures(all).net;
		return {
			cols: [C.text("date", "Date"), C.text("store", "Channel"), C.text("order", "Online order"), C.text("receipt", "Receipt"), C.text("customer", "Customer"), C.num("items", "Items (#)"), C.money("net", "Net Sales"), C.money("tax", "Tax"), C.money("total", "Total"), C.text("payment", "Payment")],
			rows,
			totals: { ...t, orders: rows.length },
			cards: [num("Online orders", rows.length), money("Net sales", t.net), money("Average order", rows.length ? t.net / rows.length : 0, "Net sales ÷ online orders"), { label: "Share of all sales", value: pct(t.net, allNet), type: "pct", tip: "Online net sales ÷ net sales of every channel" }],
			note: "Paid orders that arrived from an online store. Orders still waiting to be prepared or paid are under Online Orders (the cart button).",
		};
	},
	"in-store-channels"(ctx) {
		const rows = groupSales(activeSales(ctx).filter((s) => !ONLINE_CHANNELS.includes(s.orderChannel)), (s) => (s.platformOrderId ? "Platform: " + orderTypeOf(s) : "POS · " + orderTypeOf(s))).map((r) => ({ name: r.name, revenue: r.net, orders: r.orders })).sort((a, b) => b.revenue - a.revenue);
		return { cols: [C.text("name", "Channel"), C.money("revenue", "Revenue"), C.num("orders", "Order Count")], rows, totals: totalsRow(rows, ["revenue", "orders"]), chart: { label: "name", value: "revenue" }, note: "Handheld and kiosk channels are not separate in this POS. Channels are the POS order channels and delivery platforms." };
	},
};

// --------------------------------------------------------------------- menu --
function groupItems(ctx, keyOf) {
	const map = new Map();
	for (const x of itemLines(ctx)) {
		const k = keyOf(x.line) || "Uncategorised";
		const g = map.get(k) || { name: k, qty: 0, gross: 0, discount: 0, net: 0 };
		g.qty += x.qty;
		g.gross += x.gross;
		g.discount += x.discount;
		g.net += x.net;
		map.set(k, g);
	}
	const rows = [...map.values()].sort((a, b) => b.net - a.net);
	const sum = rows.reduce((a, r) => a + r.net, 0);
	return rows.map((r) => ({ ...r, share: pct(r.net, sum) }));
}
const MENU = {
	"sales-category"(ctx) {
		// once Sales Categories are published, items are bucketed by them; until then by their display category, as before
		const sales = (ctx.salesCategories || []).length ? (l) => salesCategoryNameOf(ctx.salesCategories, l.productId) || "Unassigned" : (l) => l.category;
		const rows = groupItems(ctx, sales);
		return { cols: [C.text("name", "Name"), C.num("qty", "Quantity (#)"), C.money("net", "Net Sales"), C.pct("share", "% of Net Sales")], rows, totals: { ...totalsRow(rows, ["qty", "net"]), share: rows.length ? 100 : 0 }, chart: { label: "name", value: "net" } };
	},
	"product-category"(ctx) {
		const map = new Map();
		for (const x of itemLines(ctx)) {
			const name = x.line.subcategory || x.line.category || "Uncategorised";
			const g = map.get(name) || { name, category: x.line.category || "—", qty: 0, net: 0 };
			g.qty += x.qty;
			g.net += x.net;
			map.set(name, g);
		}
		const all = [...map.values()].sort((a, b) => b.net - a.net);
		const sum = all.reduce((a, r) => a + r.net, 0);
		const rows = all.map((r) => ({ ...r, share: pct(r.net, sum) }));
		return { cols: [C.text("name", "Name"), C.text("category", "Sales Category"), C.num("qty", "Quantity (#)"), C.money("net", "Net Sales"), C.pct("share", "% of Net Sales")], rows, totals: { ...totalsRow(rows, ["qty", "net"]), share: rows.length ? 100 : 0 }, chart: { label: "name", value: "net" } };
	},
	"product-mix"(ctx) {
		const map = new Map();
		const catNet = {};
		let all = 0;
		for (const x of itemLines(ctx)) {
			const name = x.line.name || "Item";
			const g = map.get(name) || { name, category: x.line.subcategory || x.line.category || "Uncategorised", qty: 0, gross: 0, discount: 0, net: 0 };
			g.qty += x.qty;
			g.gross += x.gross;
			g.discount += x.discount;
			g.net += x.net;
			map.set(name, g);
			catNet[g.category] = (catNet[g.category] || 0) + x.net;
			all += x.net;
		}
		const rows = [...map.values()].sort((a, b) => b.qty - a.qty || b.net - a.net).map((r) => ({ ...r, avg: r.qty ? r.gross / r.qty : 0, ofCategory: pct(r.net, catNet[r.category]), ofTotal: pct(r.net, all) }));
		return { cols: [C.text("name", "Item"), C.text("category", "Product Category"), C.num("qty", "Quantity (#)"), C.money("avg", "Avg Price"), C.money("gross", "Gross Item Sales"), C.money("discount", "Discounts"), C.money("net", "Net Sales"), C.pct("ofCategory", "% of Category"), C.pct("ofTotal", "% of Total")], rows, totals: totalsRow(rows, ["qty", "gross", "discount", "net"]), chart: { label: "name", value: "qty" } };
	},
	"modifier-sales"(ctx) {
		const map = new Map();
		for (const x of itemLines(ctx)) for (const m of x.line.modifiers || []) {
			const key = (m.optionName || "") + "\u0000" + (x.line.name || "");
			const g = map.get(key) || { name: m.optionName || "Modifier", group: m.groupName || "Modifier", parent: x.line.name || "Item", qty: 0, sales: 0 };
			g.qty += x.qty;
			g.sales += (+m.price || 0) * x.qty;
			map.set(key, g);
		}
		const rows = [...map.values()].sort((a, b) => b.qty - a.qty);
		return { cols: [C.text("name", "Modifier"), C.text("group", "Group"), C.text("parent", "Parent Item"), C.num("qty", "Quantity (#)"), C.money("sales", "Modifier Sales")], rows, totals: totalsRow(rows, ["qty", "sales"]), chart: { label: "name", value: "qty" } };
	},
	// custom add-ons typed in at checkout (checkout.customAddons): their own revenue, apart from the item's base price and its modifiers
	"custom-addon-sales"(ctx) {
		const map = new Map();
		for (const x of itemLines(ctx)) for (const a of x.line.addons || []) {
			const key = String(a.name || "").toLowerCase() + "\u0000" + (x.line.name || "");
			const g = map.get(key) || { name: a.name || "Add-on", parent: x.line.name || "Item", qty: 0, sales: 0 };
			g.qty += x.qty;
			g.sales += (+a.price || 0) * x.qty;
			map.set(key, g);
		}
		const rows = [...map.values()].sort((a, b) => b.sales - a.sales || b.qty - a.qty);
		return { cols: [C.text("name", "Add-on"), C.text("parent", "Parent Item"), C.num("qty", "Quantity (#)"), C.money("sales", "Add-on Sales")], rows, totals: totalsRow(rows, ["qty", "sales"]), chart: { label: "name", value: "sales" }, note: "Custom add-ons typed in at checkout. Their prices are included in item sales and kept apart from modifier sales." };
	},
};

// ------------------------------------------------------------------ payroll --
function laborByEmployee(ctx) {
	const map = new Map();
	for (const e of ctx.timeEntries) {
		const d = day(e.clockIn);
		if (!inRange(d, ctx.range)) continue;
		const end = e.clockOut ? new Date(e.clockOut) : new Date();
		const breaks = (e.breaks || []).reduce((a, b) => a + (new Date(b.end || Date.now()) - new Date(b.start)), 0);
		const work = Math.max(0, end - new Date(e.clockIn) - breaks);
		const g = map.get(e.userId) || { id: e.userId, work: 0, days: {} };
		g.work += work;
		g.days[d] = (g.days[d] || 0) + work;
		map.set(e.userId, g);
	}
	return map;
}
const PAYROLL = {
	"labor-costs"(ctx) {
		const po = ctx.payroll || defaultsFor("payroll");
		const rates = ctx.rates || {};
		const rows = payrollHours(ctx.timeEntries, ctx.range, po)
			.map((h) => {
				const u = ctx.users.find((x) => x.id === h.userId);
				const rate = rates[h.userId] ?? null;
				return { name: u?.name || "Unknown", role: u?.role || "—", regular: h.regular, ot: h.ot, ot2: h.ot2, paid: h.total, rate, pay: rate === null ? null : payCost(h.buckets, rate, po) };
			})
			.sort((a, b) => b.paid - a.paid);
		const noRate = rows.filter((r) => r.rate === null).length;
		const pay = rows.reduce((a, r) => a + (r.pay || 0), 0);
		return {
			cards: [money("Labor cost", pay, "Pay for the hours below, with overtime rates, for people who have an hourly rate"), num("Paid hours", rows.reduce((a, r) => a + r.paid, 0))],
			cols: [C.text("name", "Employee"), C.text("role", "Assignment"), C.hours("regular", "Regular Hours"), C.hours("ot", "OT Hours"), C.hours("ot2", "OT 2 Hours"), C.hours("paid", "Paid Hours"), C.money("rate", "Hourly Rate"), C.money("pay", "Paid")],
			rows,
			totals: { ...totalsRow(rows, ["regular", "ot", "ot2", "paid"]), pay },
			chart: { label: "name", value: "paid" },
			note: "Regular and overtime hours follow Settings > System Options > Payroll. Pay uses each person's hourly rate (their first job, set in Settings > Users)." + (noRate ? ` ${noRate} ${noRate === 1 ? "person has" : "people have"} no hourly rate, so ${noRate === 1 ? "their" : "their"} pay is not counted.` : ""),
		};
	},
	"tips-cash"(ctx) {
		const by = new Map();
		for (const s of activeSales(ctx)) {
			const name = staffName(ctx, s.staffId);
			const g = by.get(name) || { name, cash: 0, other: 0, service: 0 };
			for (const p of paymentsOf(s)) {
				if (p.method === "Cash") g.cash += p.amount;
				else g.other += p.amount;
			}
			g.service += saleFigures(s).tips;
			by.set(name, g);
		}
		const out = [...by.values()].sort((a, b) => b.cash - a.cash);
		return { cols: [C.text("name", "Employee"), C.money("cash", "Cash Sales"), C.money("other", "Card & Other Sales"), C.money("service", "Service Charge")], rows: out, totals: totalsRow(out, ["cash", "other", "service"]), chart: { label: "name", value: "cash" }, note: "Card tips and declared tips are not recorded in this POS yet. The cash and service charge each employee handled is shown." };
	},
};

// ----------------------------------------------------------- sales vs labor --
function salesVsLabor(ctx) {
	const po = ctx.payroll || defaultsFor("payroll");
	const rates = ctx.rates || {};
	const net = new Map();
	for (const s of activeSales(ctx)) net.set(s.date, (net.get(s.date) || 0) + saleFigures(s).net);
	const hrs = new Map();
	const cost = new Map();
	let unrated = 0;
	const unratedIds = new Set();
	for (const d of payrollDays(ctx.timeEntries, ctx.range, po)) {
		hrs.set(d.date, (hrs.get(d.date) || 0) + bucketHours(d));
		const rate = rates[d.userId] ?? null;
		if (rate === null) unratedIds.add(d.userId);
		else cost.set(d.date, (cost.get(d.date) || 0) + payCost(d, rate, po));
	}
	unrated = unratedIds.size;
	const days = [...new Set([...net.keys(), ...hrs.keys()])].sort();
	const rows = days.map((d) => {
		const n = net.get(d) || 0;
		const c = cost.get(d) || 0;
		return { date: d, net: n, hours: hrs.get(d) || 0, cost: c, pct: n ? (c / n) * 100 : null, perHour: hrs.get(d) ? n / hrs.get(d) : 0 };
	});
	const t = totalsRow(rows, ["net", "hours", "cost"]);
	return {
		cards: [money("Net sales", t.net), money("Labor cost", t.cost, "Pay for hours worked, with overtime rates"), { label: "Labor %", value: t.net ? (t.cost / t.net) * 100 : 0, type: "pct", tip: "Labor cost ÷ net sales × 100" }],
		cols: [C.text("date", "Period"), C.money("net", "Net Sales"), C.hours("hours", "Labor Hours"), C.money("cost", "Labor Cost"), C.pct("pct", "Labor %"), C.money("perHour", "Sales per Labor Hour")],
		rows,
		totals: { ...t, pct: t.net ? (t.cost / t.net) * 100 : null, perHour: t.hours ? t.net / t.hours : 0 },
		chart: { label: "date", value: "net" },
		note: "Labor cost uses each person's hourly rate (set in Settings > Users) and the overtime rules in Settings > System Options > Payroll." + (unrated ? ` ${unrated} ${unrated === 1 ? "person has" : "people have"} no hourly rate and ${unrated === 1 ? "is" : "are"} not costed.` : "") + " Labor % shows a dash on a day with no sales.",
	};
}

// ----------------------------------------------------------------- not yet --
const NO_GIFT = "Gift cards are not set up in this POS yet, so there is nothing to report.";
const GIFT = {
	balances: () => unavailable([C.text("card", "Card #"), C.text("date", "Activation Date"), C.money("balance", "Outstanding Balance")], NO_GIFT),
	transactions: () => unavailable([C.text("card", "Card #"), C.time("at", "Date"), C.text("location", "Location"), C.text("employee", "Employee"), C.text("type", "TXN"), C.money("amount", "Amount")], NO_GIFT),
};
const TAXES = (ctx) => {
	const map = new Map();
	for (const s of activeSales(ctx))
		for (const l of s.lines || []) {
			if (l.code !== "TAX") continue;
			const g = map.get(l.id) || { name: String(l.name).replace(/ \([\d.]+%\)$/, ""), rate: +(String(l.name).match(/\(([\d.]+)%\)$/)?.[1] || 0), sold: 0, amount: 0 };
			g.sold += +l.basePrice || 0;
			g.amount += +l.price || 0;
			map.set(l.id, g);
		}
	const rows = [...map.values()].sort((a, b) => b.amount - a.amount);
	const cols = [C.text("name", "Tax Name"), C.pct("rate", "Tax Rate (%)"), C.money("sold", "Taxable Sales"), C.money("amount", "Tax Amount")];
	if (!rows.length) return { cols, rows, note: "No tax was collected in these reports. Add your taxes under Settings, Menu Admin, Taxes and publish them." };
	return { cols, rows, totals: totalsRow(rows, ["sold", "amount"]), chart: { label: "name", value: "amount" } };
};
const PAYMENTS = {
	"credit-card-deposits": () => unavailable([C.time("at", "Time"), C.text("what", "Description"), C.money("total", "Total")], "Card deposits need a connected card processor."),
	"credit-card-transactions": () => unavailable([C.time("at", "Time"), C.text("ref", "Reference Number"), C.text("card", "Card Number"), C.money("total", "Total"), C.text("status", "Status")], "Card transactions need a connected card processor."),
	"credit-card-summary": () => unavailable([C.text("what", "Item"), C.money("total", "Total")], "The card summary needs a connected card processor."),
};
const LOYALTY = () => unavailable([C.text("name", "Customer"), C.num("visits", "Visits"), C.money("net", "Net Sales")], "Loyalty points are not available in this POS yet.");

// ------------------------------------------------------------------ kitchen --
const ticketsIn = (ctx) => ctx.kitchenTickets.filter((t) => inRange(day(t.createdAt), ctx.range) && inLocation(t, ctx.locationId));
const KITCHEN_NOTE = "This POS records when a ticket is sent to a station, not when the kitchen finishes it, so cook and fulfil times are not shown.";
const KITCHEN = {
	"tickets-by-station"(ctx) {
		const map = new Map();
		for (const t of ticketsIn(ctx)) {
			const name = t.destination || "Kitchen";
			const g = map.get(name) || { name, tickets: 0, items: 0 };
			g.tickets += 1;
			g.items += (t.lines || []).reduce((a, l) => a + (+l.qty || 0), 0);
			map.set(name, g);
		}
		const rows = [...map.values()].sort((a, b) => b.tickets - a.tickets);
		return { cols: [C.text("name", "Station Name"), C.num("tickets", "# of Tickets Sent"), C.num("items", "Items")], rows, totals: totalsRow(rows, ["tickets", "items"]), chart: { label: "name", value: "tickets" }, note: KITCHEN_NOTE };
	},
	"tickets-by-fulfillment"(ctx) {
		const size = +ctx.extra || 60;
		const map = new Map();
		for (const t of ticketsIn(ctx)) {
			const d = new Date(t.createdAt);
			const start = new Date(d);
			start.setMinutes(Math.floor(d.getMinutes() / size) * size, 0, 0);
			if (size >= 60) start.setMinutes(0, 0, 0);
			const label = day(t.createdAt) + " " + start.toTimeString().slice(0, 5);
			const key = label + "|" + (t.destination || "Kitchen");
			const g = map.get(key) || { interval: label, station: t.destination || "Kitchen", tickets: 0 };
			g.tickets += 1;
			map.set(key, g);
		}
		const rows = [...map.values()].sort((a, b) => a.interval.localeCompare(b.interval) || a.station.localeCompare(b.station));
		return { cols: [C.text("interval", "Time Interval"), C.text("station", "Stations"), C.num("tickets", "Tickets Sent")], rows, totals: totalsRow(rows, ["tickets"]), extra: { label: "Time interval", options: [{ value: "15", label: "15 minutes" }, { value: "30", label: "30 minutes" }, { value: "60", label: "1 hour" }], value: String(size) }, note: KITCHEN_NOTE };
	},
	"ticket-details"(ctx) {
		const rows = ticketsIn(ctx).map((t) => ({ at: t.createdAt, receipt: t.orderNumber || "—", ref: t.reference || "—", station: t.destination || "Kitchen", status: t.status || "—", items: (t.lines || []).reduce((a, l) => a + (+l.qty || 0), 0) })).sort((a, b) => String(b.at).localeCompare(String(a.at)));
		return { cols: [C.time("at", "Sent to Kitchen"), C.text("receipt", "Order #"), C.text("ref", "Table / Reference"), C.text("station", "Station Name"), C.text("status", "Status"), C.num("items", "Items")], rows, totals: totalsRow(rows, ["items"]), note: KITCHEN_NOTE };
	},
	"item-details"(ctx) {
		const rows = ticketsIn(ctx).flatMap((t) => (t.lines || []).map((l) => ({ name: l.name || "Item", at: t.createdAt, qty: +l.qty || 0, receipt: t.orderNumber || "—", station: t.destination || "Kitchen" }))).sort((a, b) => String(b.at).localeCompare(String(a.at)));
		return { cols: [C.text("name", "Item Name"), C.time("at", "Sent to Kitchen"), C.num("qty", "Quantity (#)"), C.text("receipt", "Order #"), C.text("station", "Station")], rows, totals: totalsRow(rows, ["qty"]), note: KITCHEN_NOTE };
	},
};

// ------------------------------------------------------------- transactions --
const TRANSACTIONS = {
	"sales-refunds"(ctx) {
		const sales = ctx.sales.filter((s) => inRange(s.date, ctx.range) && ["completed", "partially_refunded", "refunded"].includes(s.status || "completed")).map((s) => ({ at: s.createdAt || s.date, receipt: s.receipt, type: "Sale", orderType: orderTypeOf(s), payment: s.payment || "—", employee: staffName(ctx, s.staffId), approved: "—", tip: saleFigures(s).tips, total: (+s.originalTotal || saleFigures(s).total) }));
		const refunds = refundRows(ctx.sales.filter((s) => inLocation(s, ctx.locationId)), ctx.users).filter((r) => inRange(r.date, ctx.range)).map((r) => ({ at: r.at, receipt: r.receipt, type: "Refund", orderType: "—", payment: r.payment || "—", employee: "—", approved: r.authorizedBy, tip: 0, total: -r.total }));
		const rows = [...sales, ...refunds].sort((a, b) => String(b.at).localeCompare(String(a.at)));
		const cards = [num("Total Transactions (#)", sales.length), money("Total Transaction", sales.reduce((a, r) => a + r.total, 0) + refunds.reduce((a, r) => a + r.total, 0), "Sales net of refunds"), num("Total Refunds (#)", refunds.length), money("Total Refunds", refunds.reduce((a, r) => a + r.total, 0), "", "neg")];
		return { cards, cols: [C.time("at", "Date"), C.text("receipt", "Receipt"), C.text("type", "Transaction Type"), C.text("orderType", "Order Type"), C.text("payment", "Payment Type"), C.text("employee", "Employee"), C.text("approved", "Approved By"), C.money("tip", "Tip"), C.money("total", "Total")], rows, totals: { total: rows.reduce((a, r) => a + r.total, 0), tip: rows.reduce((a, r) => a + r.tip, 0) } };
	},
	"voids-deletes"(ctx) {
		const rows = voidRows({ sales: ctx.sales.filter((s) => inLocation(s, ctx.locationId)), voidOrders: ctx.voidOrders, openOrders: ctx.openOrders, audit: ctx.supportAudit, users: ctx.users, locationId: ctx.locationId }).filter((r) => inRange(r.date, ctx.range)).map((r) => ({ at: r.at, receipt: r.receipt, kind: r.kind, payment: r.payment, by: r.by, reason: r.reason || "—", total: +r.total || 0 }));
		const count = (k) => rows.filter((r) => r.kind === k).length;
		return { cards: [num("Total Order Voids (#)", count("Voided") + count("Voided check")), num("Cleared Carts (#)", count("Cart cleared")), num("Deleted Sales (#)", count("Deleted"))], cols: [C.time("at", "Date"), C.text("receipt", "Receipt"), C.text("kind", "Transaction Type"), C.text("payment", "Payment Type"), C.text("by", "Employee"), C.text("reason", "Reason"), C.money("total", "Total")], rows, totals: totalsRow(rows, ["total"]) };
	},
	"discounts-comps"(ctx) {
		// one row per receipt. "Approved By" is the manager who approved it; a discount that needed no approval shows the person who gave it
		const rows = activeSales(ctx)
			.map((s) => ({ s, lines: (s.lines || []).filter((l) => l.isDiscount) }))
			.filter(({ lines }) => lines.length)
			.map(({ s, lines }) => {
				const user = staffName(ctx, s.staffId);
				const types = lines.map((l) => (l.code === "DISC" && discountLabel(s.discount)) || l.name || "Discount");
				return { at: s.createdAt || s.date, receipt: s.receipt, type: [...new Set(types)].join(", "), orderType: orderTypeOf(s), employee: user, approved: s.discount?.approvedBy || user + " (no approval needed)", amount: lines.reduce((a, l) => a - (+l.price || 0) * (+l.qty || 0), 0), total: +s.total || 0 };
			})
			.sort((a, b) => String(b.at).localeCompare(String(a.at)));
		return { cols: [C.time("at", "Date"), C.text("receipt", "Receipt No."), C.text("type", "Discount Type"), C.text("orderType", "Order Type"), C.text("employee", "User"), C.text("approved", "Approved By"), C.money("amount", "Discount"), C.money("total", "Bill Total")], rows, totals: totalsRow(rows, ["amount", "total"]) };
	},
	"cash-log"(ctx) {
		const rows = [];
		for (const sh of ctx.cashShifts) {
			if (!inLocation(sh, ctx.locationId)) continue;
			const who = staffName(ctx, sh.userId);
			if (inRange(day(sh.openedAt), ctx.range)) rows.push({ at: sh.openedAt, type: "Cash In", reason: "Opening float", employee: who, amount: +sh.openingCash || 0 });
			if (sh.status === "closed" && inRange(day(sh.closedAt), ctx.range) && +sh.variance) rows.push({ at: sh.closedAt, type: +sh.variance > 0 ? "Cash In" : "Cash Out", reason: "Closing difference (over / short)", employee: who, amount: +sh.variance });
		}
		rows.sort((a, b) => String(b.at).localeCompare(String(a.at)));
		const cashIn = rows.filter((r) => r.amount > 0).reduce((a, r) => a + r.amount, 0);
		const cashOut = rows.filter((r) => r.amount < 0).reduce((a, r) => a + r.amount, 0);
		return { cards: [money("Total Amount", cashIn + cashOut), money("Cash In", cashIn), money("Cash Out", cashOut, "", "neg")], cols: [C.time("at", "Date"), C.text("type", "Type"), C.text("reason", "Reason"), C.text("employee", "Employee"), C.money("amount", "Amount")], rows, totals: totalsRow(rows, ["amount"]), note: "Separate pay-in and pay-out entries are not recorded by this POS. The opening float and the closing over / short difference of each register are shown." };
	},
};

// -------------------------------------------------------------- audit trail --
const AUDIT = {
	transfer(ctx) {
		const rows = ctx.stockTransfers.filter((t) => inRange(day(t.createdAt), ctx.range)).map((t) => ({ at: t.createdAt, item: ctx.inventory.find((i) => i.id === t.itemId)?.name || "Item", from: ctx.locations.find((l) => l.id === t.fromLocationId)?.name || "—", to: ctx.locations.find((l) => l.id === t.toLocationId)?.name || "—", by: staffName(ctx, t.userId), qty: +t.qty || 0 }));
		return { cols: [C.time("at", "Date"), C.text("item", "Item"), C.text("from", "From"), C.text("to", "To"), C.text("by", "Transferred By"), C.num("qty", "Quantity")], rows, totals: totalsRow(rows, ["qty"]), note: "Stock transfers between locations are listed. Moving a check to another table or server is not logged by this POS yet." };
	},
	"timesheet-audit"(ctx) {
		const users = new Map((ctx.users || []).map((u) => [u.id, u.name]));
		const rows = (ctx.timesheetAudit || [])
			.map((a) => ({ a, d: readAudit(a.details) }))
			.filter((x) => x.d && inRange(String(x.a.at || "").slice(0, 10), ctx.range))
			.map(({ a, d }) => ({ at: a.at, employee: users.get(d.userId) || "Unknown", field: d.field + (d.reason ? " (" + d.reason + ")" : ""), old: d.old || "—", new: d.new || "—", by: users.get(a.userId) || "Unknown" }))
			.sort((x, y) => String(y.at).localeCompare(String(x.at)));
		return { cols: [C.time("at", "Changed At"), C.text("employee", "Employee"), C.text("field", "Field"), C.text("old", "Old Value"), C.text("new", "New Value"), C.text("by", "Changed By")], rows, note: rows.length ? "" : "No timesheet has been changed in this period." };
	},
};

// ----------------------------------------------------------- multi-location --
function byLocation(ctx) {
	const names = new Map(ctx.locations.map((l) => [l.id, l.name]));
	const list = ctx.allSales.filter((s) => isActiveSale(s) && inRange(s.date, ctx.range));
	return groupSales(list, (s) => names.get(s.locationId) || s.locationName || "Unassigned");
}
const MULTI = {
	summary(ctx) {
		const rows = byLocation(ctx).map((r) => ({ name: r.name, item: r.item, disc: -r.disc, refunds: -r.refunds, net: r.net, tax: r.tax, gross: r.gross, tips: r.tips, fees: r.fees, total: r.total, orders: r.orders, guests: r.guests }));
		return { cols: [C.text("name", "Restaurant Name"), C.money("item", "Item Sales"), C.money("disc", "Discounts & Comps"), C.money("refunds", "Refunds"), C.money("net", "Net Sales"), C.money("tax", "Total Tax"), C.money("gross", "Gross Sales"), C.money("tips", "Tips"), C.money("fees", "Fee"), C.money("total", "Total Sales"), C.num("orders", "Total Orders"), C.num("guests", "Total Guests")], rows: rows.sort((a, b) => b.total - a.total), totals: totalsRow(rows, ["item", "disc", "refunds", "net", "tax", "gross", "tips", "fees", "total", "orders", "guests"]), chart: { label: "name", value: "total" }, note: "All locations use the same currency in this POS, so totals are summed." };
	},
	sales(ctx) {
		const names = new Map(ctx.locations.map((l) => [l.id, l.name]));
		const list = ctx.allSales.filter((s) => isActiveSale(s) && inRange(s.date, ctx.range));
		const map = new Map();
		for (const s of list) {
			const name = names.get(s.locationId) || s.locationName || "Unassigned";
			const g = map.get(name) || { name, qty: 0, total: 0, dine: 0, take: 0, delivery: 0, other: 0 };
			const f = saleFigures(s);
			g.qty += (s.lines || []).filter((l) => !l.isDiscount && !l.isServiceCharge).reduce((a, l) => a + (+l.qty || 0), 0);
			g.total += f.net;
			const t = orderTypeOf(s).toLowerCase();
			if (/dine/.test(t)) g.dine += f.net;
			else if (/take|pick/.test(t)) g.take += f.net;
			else if (/deliver/.test(t)) g.delivery += f.net;
			else g.other += f.net;
			map.set(name, g);
		}
		const rows = [...map.values()].sort((a, b) => b.total - a.total);
		return { cols: [C.text("name", "Restaurant Name"), C.num("qty", "Quantity (#)"), C.money("total", "Total"), C.money("take", "Take Out"), C.money("delivery", "Delivery"), C.money("dine", "Dine In"), C.money("other", "Others")], rows, totals: totalsRow(rows, ["qty", "total", "take", "delivery", "dine", "other"]), chart: { label: "name", value: "total" } };
	},
	"online-orders"(ctx) {
		const names = new Map(ctx.locations.map((l) => [l.id, l.name]));
		const list = ctx.allSales.filter((s) => isActiveSale(s) && s.platformOrderId && inRange(s.date, ctx.range));
		const rows = groupSales(list, (s) => names.get(s.locationId) || s.locationName).map((r) => ({ name: r.name, orders: r.orders, sales: r.net, tips: r.tips }));
		return { cols: [C.text("name", "Restaurant Name"), C.num("orders", "Orders (#)"), C.money("sales", "Sales"), C.money("tips", "Tips")], rows, totals: totalsRow(rows, ["orders", "sales", "tips"]), chart: { label: "name", value: "sales" }, note: "Online orders are the sales that came from a delivery platform. Delivery fees are not recorded separately." };
	},
	voids(ctx) {
		const names = new Map(ctx.locations.map((l) => [l.id, l.name]));
		const rows = ctx.locations.map((l) => {
			const v = voidRows({ sales: ctx.allSales.filter((s) => s.locationId === l.id), voidOrders: ctx.voidOrders, openOrders: ctx.openOrders, audit: ctx.supportAudit, users: ctx.users, locationId: l.id }).filter((r) => inRange(r.date, ctx.range));
			const orders = v.filter((r) => r.kind === "Voided" || r.kind === "Voided check");
			const carts = v.filter((r) => r.kind === "Cart cleared");
			const sum = (a) => a.reduce((x, r) => x + (+r.total || 0), 0);
			return { name: names.get(l.id), orderCount: orders.length, orderValue: sum(orders), cartCount: carts.length, cartValue: sum(carts) };
		});
		return { cols: [C.text("name", "Restaurant Name"), C.num("orderCount", "Order Void (#)"), C.money("orderValue", "Order Void ($)"), C.num("cartCount", "Cleared Cart (#)"), C.money("cartValue", "Cleared Cart ($)")], rows, totals: totalsRow(rows, ["orderCount", "orderValue", "cartCount", "cartValue"]) };
	},
};

const BUILDERS = { sales: SALES, menu: MENU, payroll: PAYROLL, "gift-cards": GIFT, payments: PAYMENTS, kitchen: KITCHEN, transactions: TRANSACTIONS, "audit-trail": AUDIT, "multi-location": MULTI, purchasing: PURCHASING };

/**
 * Builds one report. `ctx`: { range:{from,to}, sales (location-scoped), allSales, cashShifts, timeEntries, users, locations, locationId,
 * kitchenTickets, openOrders, voidOrders, supportAudit, stockTransfers, inventory, extra }.
 * Returns { cols, rows, totals?, cards?, note?, chart?, extra? }.
 */
export function buildReport(group, sub, ctx) {
	const full = { allSales: ctx.sales, kitchenTickets: [], purchaseOrders: [], goodsReceipts: [], supplierInvoices: [], supplierPayments: [], openOrders: [], voidOrders: [], supportAudit: [], stockTransfers: [], inventory: [], locations: [], cashShifts: [], timeEntries: [], users: [], ...ctx };
	if (group === "sales-vs-labor") return salesVsLabor(full);
	if (group === "taxes") return TAXES(full);
	if (group === "loyalty") return LOYALTY();
	const fn = BUILDERS[group]?.[sub];
	return fn ? fn(full) : unavailable([], "This report is not available.");
}
