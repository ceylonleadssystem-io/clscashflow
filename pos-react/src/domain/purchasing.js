/**
 * Purchasing (pure): purchase order totals, the status flow, validation and the supplier document.
 * Orders live in data.purchaseOrders: { id, number, supplierId, supplierName, status, orderDate, expectedDate, locationId, deliveryNote,
 * lines: [{ itemId, description, qty, unit, price }], discountPct, taxPct, subtotal, discount, tax, total, notes, history }.
 */
import { esc, money } from "./format";

export const PO_STATUS = { draft: "Draft", submitted: "Waiting for approval", approved: "Approved", rejected: "Rejected", cancelled: "Cancelled" };

/** Where each status can go next. Received statuses are added with goods receiving. */
export const PO_FLOW = { draft: ["submitted", "cancelled"], submitted: ["approved", "rejected", "cancelled"], approved: ["cancelled"], rejected: ["draft"], cancelled: [] };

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

/** The next number: PO-0001, PO-0002... */
export function nextPoNumber(orders = []) {
	const last = orders.reduce((max, o) => Math.max(max, Number(String(o.number || "").replace(/\D/g, "")) || 0), 0);
	return "PO-" + String(last + 1).padStart(4, "0");
}

/** Why a purchase order cannot be saved ("" when it can). */
export function poError(f) {
	if (!f.supplierId) return "Choose a supplier.";
	const lines = (f.lines || []).filter((l) => l.description?.trim() || Number(l.qty) || Number(l.price));
	if (!lines.length) return "Add at least one item.";
	if (lines.some((l) => !l.description?.trim())) return "Every line needs a description.";
	if (lines.some((l) => !(Number(l.qty) > 0))) return "Every quantity must be greater than zero.";
	if (lines.some((l) => !(Number(l.price) >= 0))) return "Unit prices cannot be negative.";
	if (!(Number(f.discountPct || 0) >= 0 && Number(f.discountPct || 0) <= 100)) return "The discount must be between 0 and 100%.";
	if (!(Number(f.taxPct || 0) >= 0 && Number(f.taxPct || 0) <= 100)) return "The tax must be between 0 and 100%.";
	if (f.expectedDate && f.orderDate && f.expectedDate < f.orderDate) return "The delivery date cannot be before the order date.";
	return "";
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
${total("Subtotal", po.subtotal)}${po.discount ? total(`Discount (${po.discountPct}%)`, -po.discount) : ""}${po.tax ? total(`Tax (${po.taxPct}%)`, po.tax) : ""}
<tr><td colspan="4" class="r"><b>Total</b></td><td class="r"><b>${money(po.total)}</b></td></tr></tbody></table>
${po.notes ? `<p><b>Notes</b><br>${esc(po.notes)}</p>` : ""}</body></html>`;
}

/** A short message for sharing the order by WhatsApp. */
export const purchaseOrderText = (po, business = "") =>
	`${business ? business + "\n" : ""}Purchase order ${po.number}\nExpected delivery: ${po.expectedDate || "to be agreed"}\n` +
	(po.lines || []).map((l) => `- ${l.description}: ${l.qty} ${l.unit || ""} x ${money(l.price)}`).join("\n") +
	`\nTotal: ${money(po.total)}`;
