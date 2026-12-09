/**
 * Purchasing reports (pure): purchase orders, pending deliveries, delivery progress, outstanding quantities, damaged and rejected goods,
 * goods received, and what is owed to and paid to suppliers. Same shape as the other report builders: (ctx) => { cols, rows, totals?, cards?, note? }.
 * ctx: { range:{from,to}, locationId, purchaseOrders, goodsReceipts, supplierInvoices, supplierPayments, today? }. Quantities are in each item's own unit, so they are never
 * added across items. Reports about what is still to arrive look at today, not the date range.
 */
import { PO_STATUS, receivingProgress } from "./purchasing";
import { INVOICE_STATUS, balanceOf, paidTotal } from "./supplierBilling";
import { today } from "./format";

const col = (type) => (key, label) => ({ key, label, type });
const C = { text: col("text"), num: col("num"), money: col("money"), pct: col("pct") };

const inRange = (d, r) => d >= r.from && d <= r.to;
const here = (x, ctx) => !ctx.locationId || ctx.locationId === "all" || !x.locationId || x.locationId === ctx.locationId;
const orders = (ctx) => (ctx.purchaseOrders || []).filter((o) => here(o, ctx));
const receipts = (ctx) => (ctx.goodsReceipts || []).filter((r) => here(r, ctx));
const sum = (list, k) => list.reduce((s, x) => s + (+x[k] || 0), 0);
const dayCount = (from, to) => Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 86400000));

/** Order, supplier and progress of an order, for the rows that start from an order. */
const standing = (po, ctx) => {
	const p = receivingProgress(po, ctx.goodsReceipts || []);
	return { ordered: sum(p, "ordered"), accepted: sum(p, "accepted"), outstanding: sum(p, "outstanding"), lines: p };
};

/** An invoice or payment belongs to the location its order is delivered to. */
const orderHere = (x, ctx) => {
	const o = (ctx.purchaseOrders || []).find((p) => p.id === (x.purchaseOrderId || (ctx.supplierInvoices || []).find((i) => i.id === x.invoiceId)?.purchaseOrderId));
	return !o || here(o, ctx);
};
const invoices = (ctx) => (ctx.supplierInvoices || []).filter((i) => orderHere(i, ctx));
/** Invoices that still count as owed: not disputed, with money left to pay. */
const owed = (ctx) => invoices(ctx).filter((i) => i.status !== "disputed" && balanceOf(i, ctx.supplierPayments || []) > 0);
const daysOverdue = (inv, now) => (inv.dueDate && inv.dueDate < now ? dayCount(inv.dueDate, now) : 0);

export const PURCHASING = {
	"purchase-orders"(ctx) {
		const list = orders(ctx).filter((o) => inRange(o.orderDate, ctx.range));
		const rows = list
			.map((o) => ({ date: o.orderDate, number: o.number, supplier: o.supplierName, status: PO_STATUS[o.status] || o.status, expected: o.expectedDate || "-", total: o.total }))
			.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
		const live = list.filter((o) => ["approved", "partly_received", "received"].includes(o.status));
		return {
			cols: [C.text("date", "Order Date"), C.text("number", "Order"), C.text("supplier", "Supplier"), C.text("status", "Status"), C.text("expected", "Expected Delivery"), C.money("total", "Total")],
			rows,
			totals: { total: sum(rows, "total") },
			cards: [{ label: "Orders", value: rows.length, type: "num" }, { label: "Approved value", value: sum(live, "total"), type: "money", tip: "Approved, partly received and received orders. Drafts, rejected and cancelled orders are not counted." }],
			note: "Orders raised in this period, with their current status. The total includes orders that were rejected or cancelled.",
		};
	},
	"pending-deliveries"(ctx) {
		const now = ctx.today || today();
		const rows = orders(ctx)
			.filter((o) => o.status === "approved" || o.status === "partly_received")
			.map((o) => {
				const s = standing(o, ctx);
				return { number: o.number, supplier: o.supplierName, status: PO_STATUS[o.status], expected: o.expectedDate || "-", late: o.expectedDate && o.expectedDate < now ? dayCount(o.expectedDate, now) : 0, ordered: s.ordered, accepted: s.accepted, outstanding: s.outstanding };
			})
			.sort((a, b) => (a.expected === "-") - (b.expected === "-") || a.expected.localeCompare(b.expected));
		return {
			cols: [C.text("number", "Order"), C.text("supplier", "Supplier"), C.text("status", "Status"), C.text("expected", "Expected Delivery"), C.num("late", "Days Late"), C.num("ordered", "Ordered"), C.num("accepted", "Accepted"), C.num("outstanding", "Outstanding")],
			rows,
			cards: [{ label: "Orders waiting", value: rows.length, type: "num" }, { label: "Late", value: rows.filter((r) => r.late).length, type: "num", tone: "warn" }],
			note: "Approved orders that have not been fully delivered, as of today. Quantities are totals across items.",
		};
	},
	"delivery-progress"(ctx) {
		const rows = orders(ctx)
			.filter((o) => (o.status === "partly_received" || o.status === "received") && inRange(o.orderDate, ctx.range))
			.map((o) => {
				const s = standing(o, ctx);
				const mine = receipts(ctx).filter((r) => r.purchaseOrderId === o.id);
				return { number: o.number, supplier: o.supplierName, status: PO_STATUS[o.status], ordered: s.ordered, accepted: s.accepted, outstanding: s.outstanding, done: s.ordered ? Math.min(100, (s.accepted / s.ordered) * 100) : 0, deliveries: mine.length, last: mine.map((r) => r.receivedDate).sort().at(-1) || "-" };
			})
			.sort((a, b) => a.done - b.done);
		return {
			cols: [C.text("number", "Order"), C.text("supplier", "Supplier"), C.text("status", "Status"), C.num("ordered", "Ordered"), C.num("accepted", "Accepted"), C.num("outstanding", "Outstanding"), C.pct("done", "Delivered"), C.num("deliveries", "Deliveries"), C.text("last", "Last Delivery")],
			rows,
			cards: [{ label: "Partly received", value: rows.filter((r) => r.status === PO_STATUS.partly_received).length, type: "num" }, { label: "Fully received", value: rows.filter((r) => r.status === PO_STATUS.received).length, type: "num" }],
			note: "Orders raised in this period that have had at least one delivery. An order closed short shows Received with the quantity still outstanding.",
		};
	},
	"outstanding-quantities"(ctx) {
		const rows = [];
		for (const o of orders(ctx).filter((x) => x.status === "approved" || x.status === "partly_received")) {
			const p = receivingProgress(o, ctx.goodsReceipts || []);
			o.lines.forEach((l, i) => p[i].outstanding > 0 && rows.push({ number: o.number, supplier: o.supplierName, item: l.description, unit: l.unit || "", expected: o.expectedDate || "-", ordered: p[i].ordered, accepted: p[i].accepted, outstanding: p[i].outstanding }));
		}
		rows.sort((a, b) => (a.expected === "-") - (b.expected === "-") || a.expected.localeCompare(b.expected) || a.number.localeCompare(b.number));
		return {
			cols: [C.text("number", "Order"), C.text("supplier", "Supplier"), C.text("item", "Item"), C.text("unit", "Unit"), C.text("expected", "Expected Delivery"), C.num("ordered", "Ordered"), C.num("accepted", "Accepted"), C.num("outstanding", "Outstanding")],
			rows,
			cards: [{ label: "Lines outstanding", value: rows.length, type: "num" }],
			note: "What is still to arrive on approved orders, as of today. Damaged, rejected and missing goods stay outstanding until they are replaced. Quantities are not added up because items use different units.",
		};
	},
	"damaged-rejected"(ctx) {
		const rows = [];
		for (const r of receipts(ctx).filter((x) => inRange(x.receivedDate, ctx.range)))
			for (const l of r.lines) (l.damaged > 0 || l.rejected > 0) && rows.push({ date: r.receivedDate, note: r.number, number: r.poNumber, supplier: r.supplierName, item: l.description, unit: l.unit || "", damaged: l.damaged, rejected: l.rejected, remarks: l.remarks || "" });
		rows.sort((a, b) => b.date.localeCompare(a.date));
		return {
			cols: [C.text("date", "Received"), C.text("note", "Receipt"), C.text("number", "Order"), C.text("supplier", "Supplier"), C.text("item", "Item"), C.text("unit", "Unit"), C.num("damaged", "Damaged"), C.num("rejected", "Rejected"), C.text("remarks", "Remarks")],
			rows,
			cards: [{ label: "Deliveries with problems", value: new Set(rows.map((r) => r.note)).size, type: "num", tone: "warn" }, { label: "Lines affected", value: rows.length, type: "num" }],
			note: "Goods that arrived damaged or were rejected in this period, with the remark recorded at receiving. Quantities are not added up because items use different units.",
		};
	},
	"goods-received"(ctx) {
		const rows = [];
		for (const r of receipts(ctx).filter((x) => inRange(x.receivedDate, ctx.range)))
			for (const l of r.lines) rows.push({ date: r.receivedDate, note: r.number, number: r.poNumber, supplier: r.supplierName, item: l.description, unit: l.unit || "", ordered: l.ordered, accepted: l.accepted, damaged: l.damaged, rejected: l.rejected, excess: l.excess, missing: l.missing, remarks: l.remarks || "" });
		rows.sort((a, b) => b.date.localeCompare(a.date) || b.note.localeCompare(a.note));
		return {
			cols: [C.text("date", "Received"), C.text("note", "Receipt"), C.text("number", "Order"), C.text("supplier", "Supplier"), C.text("item", "Item"), C.text("unit", "Unit"), C.num("ordered", "Ordered"), C.num("accepted", "Accepted"), C.num("damaged", "Damaged"), C.num("rejected", "Rejected"), C.num("excess", "Excess"), C.num("missing", "Missing"), C.text("remarks", "Remarks")],
			rows,
			cards: [{ label: "Receipts", value: new Set(rows.map((r) => r.note)).size, type: "num" }, { label: "Lines received", value: rows.length, type: "num" }],
			note: "Every delivery recorded in this period, line by line. Only accepted quantities were added to stock. Quantities are not added up because items use different units.",
		};
	},
	"supplier-balances"(ctx) {
		const now = ctx.today || today();
		const pay = ctx.supplierPayments || [];
		const map = new Map();
		for (const inv of invoices(ctx).filter((x) => x.status !== "disputed")) {
			const left = balanceOf(inv, pay);
			const g = map.get(inv.supplierId) || { supplier: inv.supplierName, invoices: 0, total: 0, paid: 0, owing: 0, current: 0, d30: 0, d60: 0, d60plus: 0 };
			g.invoices += 1;
			g.total += inv.total;
			g.paid += paidTotal(inv, pay);
			g.owing += left;
			const late = daysOverdue(inv, now);
			g[left <= 0 || !late ? "current" : late <= 30 ? "d30" : late <= 60 ? "d60" : "d60plus"] += left;
			map.set(inv.supplierId, g);
		}
		const rows = [...map.values()].filter((g) => g.owing > 0 || g.total > 0).sort((a, b) => b.owing - a.owing);
		const keys = ["invoices", "total", "paid", "owing", "current", "d30", "d60", "d60plus"];
		return {
			cols: [C.text("supplier", "Supplier"), C.num("invoices", "Invoices"), C.money("total", "Invoiced"), C.money("paid", "Paid"), C.money("owing", "Owing"), C.money("current", "Not Yet Due"), C.money("d30", "1-30 Days Overdue"), C.money("d60", "31-60 Days Overdue"), C.money("d60plus", "Over 60 Days Overdue")],
			rows,
			totals: Object.fromEntries(keys.map((k) => [k, sum(rows, k)])),
			cards: [{ label: "Owed to suppliers", value: sum(rows, "owing"), type: "money" }, { label: "Overdue", value: sum(rows, "d30") + sum(rows, "d60") + sum(rows, "d60plus"), type: "money", tone: "warn" }],
			chart: { label: "supplier", value: "owing" },
			note: "Everything invoiced to date, as of today, by supplier. Disputed invoices are left out. Invoices with no due date count as not yet due.",
		};
	},
	"overdue-invoices"(ctx) {
		const now = ctx.today || today();
		const pay = ctx.supplierPayments || [];
		const rows = owed(ctx)
			.filter((i) => daysOverdue(i, now) > 0)
			.map((i) => ({ due: i.dueDate, late: daysOverdue(i, now), number: i.number, invoice: i.supplierInvoiceNo, order: i.poNumber, supplier: i.supplierName, check: INVOICE_STATUS[i.status], total: i.total, paid: paidTotal(i, pay), balance: balanceOf(i, pay) }))
			.sort((a, b) => b.late - a.late);
		return {
			cols: [C.text("due", "Due"), C.num("late", "Days Overdue"), C.text("number", "Invoice"), C.text("invoice", "Supplier Invoice"), C.text("order", "Order"), C.text("supplier", "Supplier"), C.text("check", "Check"), C.money("total", "Total"), C.money("paid", "Paid"), C.money("balance", "Balance")],
			rows,
			totals: { total: sum(rows, "total"), paid: sum(rows, "paid"), balance: sum(rows, "balance") },
			cards: [{ label: "Overdue invoices", value: rows.length, type: "num", tone: "warn" }, { label: "Overdue balance", value: sum(rows, "balance"), type: "money" }],
			note: "Unpaid invoices past their due date, as of today, oldest first. An invoice marked Needs review cannot be paid until it is approved.",
		};
	},
	"supplier-payments"(ctx) {
		const rows = (ctx.supplierPayments || [])
			.filter((p) => orderHere(p, ctx) && inRange(p.date, ctx.range))
			.map((p) => ({ date: p.date, number: p.number, supplier: p.supplierName, invoice: p.invoiceNumber, supplierInvoice: p.supplierInvoiceNo, method: p.method, reference: p.reference || "", amount: p.amount }))
			.sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
		const methods = new Map();
		rows.forEach((r) => methods.set(r.method, (methods.get(r.method) || 0) + r.amount));
		return {
			cols: [C.text("date", "Paid"), C.text("number", "Payment"), C.text("supplier", "Supplier"), C.text("invoice", "Invoice"), C.text("supplierInvoice", "Supplier Invoice"), C.text("method", "Method"), C.text("reference", "Reference"), C.money("amount", "Amount")],
			rows,
			totals: { amount: sum(rows, "amount") },
			cards: [{ label: "Payments", value: rows.length, type: "num" }, { label: "Total paid", value: sum(rows, "amount"), type: "money" }, ...[...methods].map(([label, value]) => ({ label, value, type: "money" }))],
			note: "Money paid to suppliers in this period, with the totals by payment method.",
		};
	},
	"invoices-to-review"(ctx) {
		const rows = invoices(ctx)
			.filter((i) => i.status === "flagged")
			.map((i) => ({ date: i.invoiceDate, number: i.number, invoice: i.supplierInvoiceNo, order: i.poNumber, supplier: i.supplierName, total: i.total, diff: i.totalDiff, flags: (i.flags || []).join(" ") }))
			.sort((a, b) => a.date.localeCompare(b.date));
		return {
			cols: [C.text("date", "Invoice Date"), C.text("number", "Invoice"), C.text("invoice", "Supplier Invoice"), C.text("order", "Order"), C.text("supplier", "Supplier"), C.money("total", "Total"), C.money("diff", "Over / Under Agreed"), C.text("flags", "Differences")],
			rows,
			totals: { total: sum(rows, "total"), diff: sum(rows, "diff") },
			cards: [{ label: "Waiting for review", value: rows.length, type: "num", tone: "warn" }, { label: "Value", value: sum(rows, "total"), type: "money" }],
			note: "Invoices that differ from the order or the goods accepted and have not yet been approved or disputed, oldest first.",
		};
	},
};
