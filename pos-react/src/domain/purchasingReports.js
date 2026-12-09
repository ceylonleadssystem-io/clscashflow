/**
 * Purchasing reports (pure): purchase orders, pending deliveries, delivery progress, outstanding quantities, damaged and rejected goods,
 * and goods received. Same shape as the other report builders: (ctx) => { cols, rows, totals?, cards?, note? }.
 * ctx: { range:{from,to}, locationId, purchaseOrders, goodsReceipts, today? }. Quantities are in each item's own unit, so they are never
 * added across items. Reports about what is still to arrive look at today, not the date range.
 */
import { PO_STATUS, receivingProgress } from "./purchasing";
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
};
