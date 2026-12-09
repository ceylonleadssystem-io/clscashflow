/**
 * Supplier invoices and payments (pure): checking an invoice against the order and what was accepted, flagging differences before payment,
 * and what is paid, owing or overdue.
 * Invoices live in data.supplierInvoices: { id, number, supplierInvoiceNo, purchaseOrderId, poNumber, supplierId, supplierName, invoiceDate, dueDate,
 * lines: [{ lineIndex, description, unit, qty, price, agreedPrice, billable }], discountPct, taxPct, subtotal, discount, tax, total, expectedTotal,
 * totalDiff, flags, status, notes, history }. Payments live in data.supplierPayments: { id, number, invoiceId, amount, date, method, reference, note }.
 */
import { hasErrors, poTotals, receivingProgress } from "./purchasing";

export const INVOICE_STATUS = { matched: "Matches the order", flagged: "Needs review", approved: "Approved for payment", disputed: "Disputed" };
export const PAYMENT_METHODS = ["Bank transfer", "Cash", "Cheque", "Card", "Other"];

/** Only an invoice that matches the order, or one a reviewer approved, can be paid. */
export const isPayable = (inv) => inv.status === "matched" || inv.status === "approved";

const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const n = (v) => Number(v) || 0;

/** Per order line, the quantity already billed on other invoices (disputed invoices do not count). */
export function invoicedQty(po, invoices = [], exceptId = "") {
	const out = po.lines.map(() => 0);
	for (const inv of invoices) {
		if (inv.purchaseOrderId !== po.id || inv.id === exceptId || inv.status === "disputed") continue;
		inv.lines.forEach((l) => (out[l.lineIndex] += n(l.qty)));
	}
	return out;
}

/** What can still be billed on each line: accepted goods not yet invoiced. */
export function billableQty(po, receipts, invoices, exceptId = "") {
	const billed = invoicedQty(po, invoices, exceptId);
	return receivingProgress(po, receipts).map((p, i) => Math.max(0, p.accepted - billed[i]));
}

/**
 * Compare an invoice form ({ id, lines: [{ lineIndex, qty, price }], discountPct, taxPct }) with the order and the accepted goods.
 * A line is flagged when it bills more than was accepted and not yet invoiced, or at a price other than the agreed one; the whole invoice
 * is flagged when its total differs from what the agreed prices give (for example a different discount or tax).
 * Billing less than was accepted is shown but not flagged, since the rest may come on a later invoice.
 */
export function invoiceCheck(po, receipts, invoices, form) {
	const billable = billableQty(po, receipts, invoices, form.id);
	const rows = form.lines
		.filter((l) => n(l.qty) > 0)
		.map((l) => {
			const src = po.lines[l.lineIndex];
			const qty = n(l.qty);
			const price = n(l.price);
			return { lineIndex: l.lineIndex, description: src.description, unit: src.unit, qty, price, agreedPrice: src.price, billable: billable[l.lineIndex], qtyDiff: r2(qty - billable[l.lineIndex]), priceDiff: r2(price - src.price) };
		});
	const billed = poTotals(rows, form.discountPct, form.taxPct);
	const expected = poTotals(rows.map((r) => ({ qty: Math.min(r.qty, r.billable), price: r.agreedPrice })), po.discountPct, po.taxPct);
	const totalDiff = r2(billed.total - expected.total);
	const flags = [];
	for (const r of rows) {
		if (r.qtyDiff > 0) flags.push(`${r.description}: billed ${r.qty} but only ${r.billable} accepted and not yet invoiced.`);
		if (r.priceDiff !== 0) flags.push(`${r.description}: billed at ${r.price}, agreed ${r.agreedPrice}.`);
	}
	if (!flags.length && Math.abs(totalDiff) > 0.005) flags.push(`The invoice total differs from the agreed total by ${totalDiff} (check the discount and tax).`);
	return { rows, billed, expected, totalDiff, flags, status: flags.length ? "flagged" : "matched" };
}

/**
 * Why an invoice cannot be saved, field by field: { purchaseOrderId, supplierInvoiceNo, invoiceDate, dueDate, items, lines: [{ qty, price }],
 * discountPct, taxPct } holding only what is wrong.
 */
export function invoiceFieldErrors(f, po, invoices = []) {
	const e = { lines: (f.lines || []).map(() => ({})) };
	if (!po) e.purchaseOrderId = "Choose the purchase order.";
	const no = String(f.supplierInvoiceNo || "").trim();
	if (!no) e.supplierInvoiceNo = "Enter the supplier's invoice number.";
	else if (po && invoices.some((i) => i.id !== f.id && i.supplierId === po.supplierId && i.supplierInvoiceNo.toLowerCase() === no.toLowerCase())) e.supplierInvoiceNo = "This supplier invoice number is already recorded.";
	if (!f.invoiceDate) e.invoiceDate = "Enter the invoice date.";
	if (f.dueDate && f.invoiceDate && f.dueDate < f.invoiceDate) e.dueDate = "The due date cannot be before the invoice date.";
	if (!(f.lines || []).some((l) => n(l.qty) > 0)) e.items = "Enter the billed quantity on at least one line.";
	(f.lines || []).forEach((l, i) => {
		if (!(n(l.qty) >= 0)) e.lines[i].qty = "Quantity cannot be negative.";
		if (!(n(l.price) >= 0)) e.lines[i].price = "Price cannot be negative.";
	});
	if (!(n(f.discountPct) >= 0 && n(f.discountPct) <= 100)) e.discountPct = "The discount must be between 0 and 100%.";
	if (!(n(f.taxPct) >= 0 && n(f.taxPct) <= 100)) e.taxPct = "The tax must be between 0 and 100%.";
	return e;
}
/** Why an invoice cannot be saved ("" when it can). */
export function invoiceError(f, po, invoices = []) {
	const e = invoiceFieldErrors(f, po, invoices);
	if (!hasErrors(e)) return "";
	const lineMsg = (e.lines || []).map((l) => l.qty || l.price).find(Boolean);
	return e.purchaseOrderId || e.supplierInvoiceNo || e.invoiceDate || e.dueDate || e.items || lineMsg || e.discountPct || e.taxPct;
}

export const paidTotal = (inv, payments = []) => r2(payments.filter((p) => p.invoiceId === inv.id).reduce((s, p) => s + n(p.amount), 0));
export const balanceOf = (inv, payments = []) => Math.max(0, r2(inv.total - paidTotal(inv, payments)));

/** "Paid", "Partly paid" or "Unpaid", and whether it is overdue (a due date in the past with money still owing). */
export function paymentState(inv, payments = [], todayDate = "") {
	const paid = paidTotal(inv, payments);
	const left = balanceOf(inv, payments);
	return { label: left <= 0 ? "Paid" : paid > 0 ? "Partly paid" : "Unpaid", overdue: left > 0 && !!inv.dueDate && !!todayDate && inv.dueDate < todayDate };
}

/** Why a payment cannot be recorded, field by field: { general, amount, date } holding only what is wrong. */
export function paymentFieldErrors(inv, payments, f) {
	const e = {};
	if (!isPayable(inv)) e.general = inv.status === "disputed" ? "This invoice is disputed and cannot be paid." : "This invoice has differences and must be approved for payment first.";
	const amount = n(f.amount);
	if (!(amount > 0)) e.amount = "Enter the amount paid.";
	else if (amount > balanceOf(inv, payments) + 0.005) e.amount = `Only ${balanceOf(inv, payments)} is still owing on this invoice.`;
	if (!f.date) e.date = "Enter the payment date.";
	return e;
}
/** Why a payment cannot be recorded ("" when it can). */
export const paymentError = (inv, payments, f) => Object.values(paymentFieldErrors(inv, payments, f)).find(Boolean) || "";
