/**
 * Purchasing (pure): purchase order totals, the status flow, validation and the supplier document.
 * Orders live in data.purchaseOrders: { id, number, supplierId, supplierName, status, orderDate, expectedDate, locationId, deliveryNote,
 * lines: [{ itemId, description, qty, unit, price }], discountPct, taxId, taxName, taxPct, subtotal, discount, tax, total, notes, history }.
 * taxId is a tax from Settings (taxPct is its rate when the order was saved); with no taxId, taxPct is a rate typed in.
 */
import { esc, money } from "./format";
import { partsOf } from "./taxes";
import { emailError, phoneError } from "./validators";

export const PO_STATUS = { draft: "Draft", submitted: "Waiting for approval", approved: "Approved", partly_received: "Partly received", received: "Received", rejected: "Rejected", cancelled: "Cancelled" };

/** Where each status can go next by hand. Receiving goods moves an approved order to partly received or received by itself; a partly received order can be closed when the rest will not come. */
export const PO_FLOW = { draft: ["submitted", "cancelled"], submitted: ["approved", "rejected", "cancelled"], approved: ["cancelled"], partly_received: ["received"], received: [], rejected: ["draft"], cancelled: [] };

/** A purchase order can be edited only while it is a draft. */
export const poEditable = (po) => !po || po.status === "draft";

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const pct = (v) => Math.min(100, Math.max(0, Number(v) || 0));

/** Subtotal, discount, tax and total: the discount comes off the subtotal, then tax is added to what is left. */
export function poTotals(lines = [], discountPct = 0, taxPct = 0) {
	const subtotal = r2(lines.reduce((sum, l) => sum + (Number(l.qty) || 0) * (Number(l.price) || 0), 0));
	const discount = r2((subtotal * pct(discountPct)) / 100);
	const tax = r2(((subtotal - discount) * pct(taxPct)) / 100);
	return { subtotal, discount, tax, total: r2(subtotal - discount + tax) };
}

/** The active taxes of the business (Settings, Taxes) that an order can use. */
export const activeTaxes = (settings = {}) => (Array.isArray(settings.taxes) ? settings.taxes : []).filter((t) => t.status === "active");

/** A tax's rate in percent: the sum of its single taxes (a group applies each member to the same amount). 0 when it is inactive or unknown. */
export const taxRate = (taxId, taxes = []) => Math.round(partsOf(taxId, taxes).reduce((s, p) => s + p.rate, 0) * 1000) / 1000;

/** The next number: PO-0001, PO-0002... */
export const nextNumber = (prefix, rows) => prefix + String(rows.reduce((max, o) => Math.max(max, Number(String(o.number || "").replace(/\D/g, "")) || 0), 0) + 1).padStart(4, "0");
export const nextPoNumber = (orders = []) => nextNumber("PO-", orders);
export const nextGrnNumber = (receipts = []) => nextNumber("GRN-", receipts);

/** An order can take a delivery while it is approved or only partly received. */
export const canReceive = (po) => po?.status === "approved" || po?.status === "partly_received";

const QTY_KEYS = ["accepted", "damaged", "rejected", "excess", "missing"];
const n = (v) => Number(v) || 0;

/**
 * What each order line stands at: ordered, and the totals of every delivery so far.
 * Only accepted goods count against the order, so damaged, rejected or missing goods stay outstanding until replaced.
 * Returns one row per order line: { ordered, accepted, damaged, rejected, excess, missing, outstanding }.
 */
export function receivingProgress(po, receipts = []) {
	const mine = receipts.filter((r) => r.purchaseOrderId === po.id);
	return po.lines.map((l, i) => {
		const row = { ordered: n(l.qty), accepted: 0, damaged: 0, rejected: 0, excess: 0, missing: 0 };
		for (const r of mine) {
			const d = r.lines.find((x) => x.lineIndex === i);
			if (d) QTY_KEYS.forEach((k) => (row[k] += n(d[k])));
		}
		return { ...row, outstanding: Math.max(0, row.ordered - row.accepted) };
	});
}

/** The status an order has after a delivery: received when nothing is outstanding, else partly received. */
export const statusAfterReceiving = (progress) => (progress.every((p) => p.outstanding <= 0) ? "received" : "partly_received");

/** True when a field-error object (from the functions below) holds any message. Lists hold one object per line. */
export const hasErrors = (e) => Object.values(e).some((v) => (Array.isArray(v) ? v.some((x) => x && Object.keys(x).length) : !!v));

/** The first message of a field-error object: plain fields first, then the line fields (in `lineKeys` order) across all lines. */
const firstError = (e, plain, lineKeys, after = []) =>
	[...plain.map((k) => e[k]), ...lineKeys.flatMap((k) => (e.lines || []).map((l) => l?.[k])), ...after.map((k) => e[k])].find(Boolean) || "";

/**
 * Why a delivery cannot be saved, field by field: { general, lines: [{ accepted, damaged, rejected, excess, missing, remarks }] } with one
 * entry per delivery line (empty when fine). `lines` are the delivery lines, `progress` the order's standing before it.
 */
export function receiptFieldErrors(lines, progress) {
	const e = { lines: lines.map(() => ({})) };
	if (!lines.some((l) => QTY_KEYS.some((k) => n(l[k]) > 0))) e.general = "Enter what was delivered on at least one line.";
	lines.forEach((l, i) => {
		for (const k of QTY_KEYS) if (!(n(l[k]) >= 0)) e.lines[i][k] = "Cannot be negative.";
		const p = progress[l.lineIndex];
		if (!e.lines[i].accepted && n(l.accepted) > p.outstanding) e.lines[i].accepted = `Only ${p.outstanding} is outstanding. Put anything above the ordered quantity under Excess.`;
		if ((n(l.damaged) > 0 || n(l.rejected) > 0) && !String(l.remarks || "").trim()) e.lines[i].remarks = "Add a remark for the damaged or rejected goods.";
	});
	return e;
}
/** Why a delivery cannot be saved ("" when it can). */
export const receiptError = (lines, progress) => firstError(receiptFieldErrors(lines, progress), ["general"], [...QTY_KEYS, "remarks"]);

/**
 * Why a purchase order cannot be saved, field by field: { supplierId, items, lines: [{ description, qty, price }], discountPct, taxPct,
 * expectedDate }, holding only what is wrong. A line with nothing filled in is ignored.
 */
export function poFieldErrors(f) {
	const e = { lines: (f.lines || []).map(() => ({})) };
	if (!f.supplierId) e.supplierId = "Choose a supplier.";
	const used = (f.lines || []).map((l) => !!(l.description?.trim() || Number(l.qty) || Number(l.price)));
	if (!used.some(Boolean)) e.items = "Add at least one item.";
	(f.lines || []).forEach((l, i) => {
		if (!used[i]) return;
		if (!l.description?.trim()) e.lines[i].description = "Enter a description.";
		if (!(Number(l.qty) > 0)) e.lines[i].qty = "Quantity must be greater than zero.";
		if (!(Number(l.price) >= 0)) e.lines[i].price = "Unit price cannot be negative.";
	});
	if (!(Number(f.discountPct || 0) >= 0 && Number(f.discountPct || 0) <= 100)) e.discountPct = "The discount must be between 0 and 100%.";
	if (!(Number(f.taxPct || 0) >= 0 && Number(f.taxPct || 0) <= 100)) e.taxPct = "The tax must be between 0 and 100%.";
	if (f.expectedDate && f.orderDate && f.expectedDate < f.orderDate) e.expectedDate = "The delivery date cannot be before the order date.";
	return e;
}
/** Why a purchase order cannot be saved ("" when it can). */
export const poError = (f) => firstError(poFieldErrors(f), ["supplierId", "items"], ["description", "qty", "price"], ["discountPct", "taxPct", "expectedDate"]);

/** Why a supplier cannot be saved, field by field: { name, phone, email } holding only what is wrong. `suppliers` are the others in the list. */
export function supplierFieldErrors(f, suppliers = []) {
	const e = {};
	const name = String(f.name || "").trim();
	if (!name) e.name = "Enter the supplier's name.";
	else if (name.length > 80) e.name = "The name is too long (80 characters at most).";
	else if (suppliers.some((s) => s.id !== f.id && s.name.toLowerCase() === name.toLowerCase())) e.name = `${name} is already in the supplier list.`;
	if (phoneError(f.phone)) e.phone = phoneError(f.phone);
	if (emailError(f.email)) e.email = emailError(f.email);
	return e;
}

/** The supplier document: a printable page with the lines and totals. */
export function purchaseOrderHtml(po, { business = "", location = "" } = {}) {
	const rows = (po.lines || [])
		.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td class="r">${esc(l.qty)} ${esc(l.unit || "")}</td><td class="r">${money(l.price)}</td><td class="r">${money((Number(l.qty) || 0) * (Number(l.price) || 0))}</td></tr>`)
		.join("");
	const total = (label, value) => `<tr><td colspan="4" class="r">${label}</td><td class="r">${money(value)}</td></tr>`;
	return `<!doctype html><html><head><meta charset="utf-8"><title>${esc(po.number)}</title><style>
body{font:14px/1.45 system-ui,sans-serif;margin:32px;color:#222}h1{margin:0 0 4px}table{width:100%;border-collapse:collapse;margin-top:18px}
th,td{border-bottom:1px solid #ddd;padding:7px 6px;text-align:left}.r{text-align:right}.meta{display:flex;justify-content:space-between;gap:24px;margin-top:14px}
</style></head><body>
<h1>Purchase Order ${esc(po.number)}</h1><div>${esc(business)}</div>
<div class="meta"><div><b>Supplier</b><br>${esc(po.supplierName)}</div>
<div><b>Order date</b> ${esc(po.orderDate)}<br><b>Expected delivery</b> ${esc(po.expectedDate || "-")}<br><b>Deliver to</b> ${esc(location || "-")}${po.deliveryNote ? "<br>" + esc(po.deliveryNote) : ""}</div></div>
<table><thead><tr><th>#</th><th>Description</th><th class="r">Quantity</th><th class="r">Unit price</th><th class="r">Amount</th></tr></thead><tbody>${rows}
${total("Subtotal", po.subtotal)}${po.discount ? total(`Discount (${po.discountPct}%)`, -po.discount) : ""}${po.tax ? total(`Tax (${po.taxName ? po.taxName + " " : ""}${po.taxPct}%)`, po.tax) : ""}
<tr><td colspan="4" class="r"><b>Total</b></td><td class="r"><b>${money(po.total)}</b></td></tr></tbody></table>
${po.notes ? `<p><b>Notes</b><br>${esc(po.notes)}</p>` : ""}</body></html>`;
}

/** A short message for sharing the order by WhatsApp. */
export const purchaseOrderText = (po, business = "") =>
	`${business ? business + "\n" : ""}Purchase order ${po.number}\nExpected delivery: ${po.expectedDate || "to be agreed"}\n` +
	(po.lines || []).map((l) => `- ${l.description}: ${l.qty} ${l.unit || ""} x ${money(l.price)}`).join("\n") +
	`\nTotal: ${money(po.total)}`;
