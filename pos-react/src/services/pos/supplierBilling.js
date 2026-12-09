/**
 * Supplier billing actions: record a supplier invoice (checked against the order and the accepted goods), approve or dispute an
 * invoice that has differences, and record payments against it.
 */
import { T } from "../../db/tables";
import { nowIso, today } from "../../domain/format";
import { can } from "../../domain/access";
import { PO_STATUS, nextNumber } from "../../domain/purchasing";
import { INVOICE_STATUS, balanceOf, invoiceCheck, invoiceError, paidTotal, paymentError } from "../../domain/supplierBilling";
import { newId } from "./common";
import { createLogger } from "../../utils/logger";

const log = createLogger("supplierBilling");

const trimmed = (v) => String(v ?? "").trim();
const entry = (ctx, status, note = "") => ({ at: nowIso(), userId: ctx.session().userId || "", status, note });
const allowed = (ctx, key) => can(ctx.session().user, key, ctx.data().settings);

/**
 * Record a supplier invoice. `form` is { purchaseOrderId, supplierInvoiceNo, invoiceDate, dueDate, discountPct, taxPct, notes,
 * lines: [{ lineIndex, qty, price }] }. It is saved as matched, or flagged with the differences found. Returns the invoice.
 */
export async function saveSupplierInvoice(ctx, form) {
	const d = ctx.data();
	const po = d.purchaseOrders.find((o) => o.id === form.purchaseOrderId);
	const error = invoiceError(form, po, d.supplierInvoices);
	if (error) return void (await ctx.ui.alert(error));
	if (["draft", "submitted", "rejected", "cancelled"].includes(po.status)) return void (await ctx.ui.alert(`${po.number} is ${PO_STATUS[po.status].toLowerCase()}. Invoices can be recorded once it is approved.`));
	const check = invoiceCheck(po, d.goodsReceipts, d.supplierInvoices, form);
	const invoice = {
		id: newId("sinv"),
		number: nextNumber("SINV-", d.supplierInvoices),
		supplierInvoiceNo: trimmed(form.supplierInvoiceNo),
		purchaseOrderId: po.id,
		poNumber: po.number,
		supplierId: po.supplierId,
		supplierName: po.supplierName,
		invoiceDate: form.invoiceDate,
		dueDate: form.dueDate || "",
		lines: check.rows.map(({ lineIndex, description, unit, qty, price, agreedPrice, billable }) => ({ lineIndex, description, unit, qty, price, agreedPrice, billable })),
		discountPct: Number(form.discountPct) || 0,
		taxPct: Number(form.taxPct) || 0,
		...check.billed,
		expectedTotal: check.expected.total,
		totalDiff: check.totalDiff,
		flags: check.flags,
		status: check.status,
		notes: trimmed(form.notes),
		history: [entry(ctx, check.status, check.flags.join(" "))],
		createdBy: ctx.session().userId || "",
		createdAt: nowIso(),
	};
	await ctx.store.write((tx) => tx.put(T.supplierInvoices, invoice));
	log.info("supplier invoice recorded", { number: invoice.number, order: po.number, status: invoice.status, total: invoice.total });
	ctx.ui.notice(check.flags.length ? `${invoice.number} saved with ${check.flags.length} difference${check.flags.length === 1 ? "" : "s"}. It needs review before payment.` : `${invoice.number} matches ${po.number} and is ready for payment.`);
	return invoice;
}

/** Approve an invoice for payment (one that needs review, or a disputed one) or dispute it (one with no payments yet). Needs the approve permission. */
export async function reviewSupplierInvoice(ctx, id, decision) {
	const d = ctx.data();
	const inv = d.supplierInvoices.find((i) => i.id === id);
	if (!inv) return;
	if (!allowed(ctx, "purchasing.approve")) return void (await ctx.ui.alert("You do not have permission to approve or dispute supplier invoices."));
	if (decision === "approved" ? !["flagged", "disputed"].includes(inv.status) : paidTotal(inv, d.supplierPayments) > 0 || inv.status === "disputed")
		return void (await ctx.ui.alert(decision === "approved" ? `${inv.number} does not need approval.` : `${inv.number} cannot be disputed once it is paid or already disputed.`));
	const answer = await ctx.ui.prompt(decision === "approved" ? `Why is ${inv.number} approved for payment despite the differences? (optional)` : `Why is ${inv.number} disputed? (optional)`);
	if (answer === null || answer === undefined) return;
	await ctx.store.write((tx) => tx.put(T.supplierInvoices, { ...inv, status: decision, history: [...(inv.history || []), entry(ctx, decision, trimmed(answer))] }));
	log.info("supplier invoice reviewed", { number: inv.number, decision });
	ctx.ui.notice(`${inv.number}: ${INVOICE_STATUS[decision].toLowerCase()}.`);
	return true;
}

/** Record a payment against an invoice that is payable. `form` is { amount, date, method, reference, note }. Returns the payment. */
export async function recordSupplierPayment(ctx, invoiceId, form) {
	const d = ctx.data();
	const inv = d.supplierInvoices.find((i) => i.id === invoiceId);
	if (!inv) return;
	if (!allowed(ctx, "purchasing.pay")) return void (await ctx.ui.alert("You do not have permission to record supplier payments."));
	const error = paymentError(inv, d.supplierPayments, form);
	if (error) return void (await ctx.ui.alert(error));
	const payment = {
		id: newId("pay"),
		number: nextNumber("PAY-", d.supplierPayments),
		invoiceId: inv.id,
		invoiceNumber: inv.number,
		supplierInvoiceNo: inv.supplierInvoiceNo,
		supplierId: inv.supplierId,
		supplierName: inv.supplierName,
		amount: Number(form.amount),
		date: form.date || today(),
		method: form.method || "Bank transfer",
		reference: trimmed(form.reference),
		note: trimmed(form.note),
		paidBy: ctx.session().userId || "",
		createdAt: nowIso(),
	};
	await ctx.store.write((tx) => tx.put(T.supplierPayments, payment));
	const left = balanceOf(inv, [payment, ...d.supplierPayments]);
	log.info("supplier payment recorded", { number: payment.number, invoice: inv.number, amount: payment.amount, left });
	ctx.ui.notice(`${payment.number} saved. ${inv.number} is ${left > 0 ? "partly paid" : "paid in full"}.`);
	return payment;
}

