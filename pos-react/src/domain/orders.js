/**
 * Order numbering (ORD-0001): parsing and formatting, picking the next sequence, a one-off migration of
 * legacy receipt numbers, and the open-order total.
 */
/** Order numbering (ORD-0001) and open-order helpers. */
import { discountAmount } from "./cart";
import { reasonOf } from "./discounts";
import { seriesFor } from "./devices";

const NUMBER = /^ORD-(?:([A-Z]{1,2})-)?(\d+)$/;

/** { series, n } of a POS number, or null. The series is the register's receipt letter ("" for plain ORD-0001). */
export const parseOrderNumber = (value) => {
	const m = String(value || "").match(NUMBER);
	return m ? { series: m[1] || "", n: +m[2] } : null;
};

/** The number's place in `series` (0 when it belongs to another series or is not a POS number). */
export const orderSequenceFrom = (value, series = "") => {
	const parsed = parseOrderNumber(value);
	return parsed && parsed.series === series ? parsed.n : 0;
};

export const isSequential = (value) => /^ORD-(?:[A-Z]{1,2}-)?\d{4,}$/.test(String(value || ""));

export const formatOrderNumber = (n, series = "") => "ORD-" + (series ? series + "-" : "") + String(n).padStart(4, "0");

/**
 * Next place in a series (never reuses a number, also not one of a deleted sale). A lettered series counts on its own; its first
 * number carries on from the highest number in use. meta.nextOrderSequence belongs to the plain series.
 */
export function nextSequence(meta, sales, openOrders, series = "") {
	const numbers = [
		...sales.flatMap((s) => [s.orderNumber, s.receipt]),
		...openOrders.map((o) => o.orderNumber),
		...(meta.deletedIds?.saleReceipts || []),
	];
	const highest = (place) => numbers.reduce((max, v) => Math.max(max, place(v)), 0);
	const own = highest((v) => orderSequenceFrom(v, series));
	const saved = Math.max(1, Math.floor(+meta.nextOrderSequence || 1));
	if (!series) return Math.max(saved, own + 1);
	return own ? own + 1 : Math.max(saved, highest((v) => parseOrderNumber(v)?.n || 0) + 1);
}

/** The next number for this device: { seq, series, number }. */
export function nextOrderNumber(data, deviceId) {
	const series = seriesFor(data.settings, deviceId);
	const seq = nextSequence(data.meta, data.sales, data.openOrders, series);
	return { seq, series, number: formatOrderNumber(seq, series) };
}

const orderTime = (item) => {
	const t = Date.parse(item.createdAt || item.openedAt || item.date || "");
	return Number.isFinite(t) ? t : 0;
};

/**
 * One-off migration: legacy random receipt numbers -> ORD-0001..N.
 * Returns { sales, openOrders, nextOrderSequence, changed }.
 */
export function migrateOrderNumbers(sales, openOrders, meta) {
	const all = [...sales, ...openOrders];
	if (meta.orderSequenceVersion === 2 && all.every((i) => isSequential(i.orderNumber || i.receipt)))
		return { sales, openOrders, changed: false };
	const records = [
		...sales.map((item) => ({ item: { ...item }, kind: "sale" })),
		...openOrders.map((item) => ({ item: { ...item }, kind: "order" })),
	].sort((a, b) => orderTime(a.item) - orderTime(b.item));
	let sequence = 1;
	const used = new Set();
	records.forEach((r) => {
		const current = r.item.orderNumber || r.item.receipt;
		if (isSequential(current) && !used.has(current)) {
			used.add(current);
			sequence = Math.max(sequence, orderSequenceFrom(current) + 1);
			return;
		}
		while (used.has(formatOrderNumber(sequence))) sequence++;
		const number = formatOrderNumber(sequence++);
		r.item.orderNumber = number;
		if (r.kind === "sale") r.item.receipt = number;
		used.add(number);
	});
	const newSales = records.filter((r) => r.kind === "sale").map((r) => r.item);
	const newOrders = records.filter((r) => r.kind === "order").map((r) => r.item);
	newSales.forEach((sale) => {
		const order = newOrders.find((o) => o.id === sale.openOrderId);
		if (order) {
			sale.orderNumber = order.orderNumber;
			sale.receipt = order.orderNumber;
		}
	});
	// keep original list order
	const byId = (list) => new Map(list.map((x) => [x.id, x]));
	const s = byId(newSales);
	const o = byId(newOrders);
	return {
		sales: sales.map((x) => s.get(x.id) || x),
		openOrders: openOrders.map((x) => o.get(x.id) || x),
		nextOrderSequence: Math.max(sequence, 1),
		changed: true,
	};
}

export function orderTotal(order) {
	const subtotal = (order.lines || []).reduce((a, l) => a + l.price * l.qty, 0);
	return Math.max(0, subtotal - (order.discount?.amount || 0));
}

/**
 * Merges open order `source` into `target`: identical lines (same key) add up quantities, the target keeps its
 * reference, customer and discount (falling back to the source's when it has none).
 * Returns { target, source } ready to save; the source is marked merged.
 */
export function mergeOrders(target, source, now = new Date().toISOString()) {
	const lines = (target.lines || []).map((l) => ({ ...l }));
	for (const l of source.lines || []) {
		const same = lines.find((x) => x.key && x.key === l.key);
		if (same) same.qty += l.qty;
		else lines.push({ ...l });
	}
	const base = +target.discount?.value > 0 ? target.discount : +source.discount?.value > 0 ? source.discount : target.discount || { type: "percent", value: 0 };
	const discount = { type: base.type, value: base.value, ...reasonOf(base), amount: discountAmount(lines, base) };
	return {
		target: { ...target, lines, discount, customerId: target.customerId || source.customerId || "", updatedAt: now },
		source: { ...source, status: "merged", mergedInto: target.id, closedAt: now },
	};
}
