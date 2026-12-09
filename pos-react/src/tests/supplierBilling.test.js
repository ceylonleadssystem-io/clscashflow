/**
 * Tests for supplier invoices and payments: checking an invoice against the order and the accepted goods, flagging differences before
 * payment, approving or disputing, part payments, and who may pay.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { balanceOf, paymentState } from "../domain/supplierBilling";
import { createHarness } from "./harness";

const inv = (poId, o = {}) => ({ id: "", purchaseOrderId: poId, supplierInvoiceNo: "INV-77", invoiceDate: "2026-12-06", dueDate: "2026-12-20", discountPct: "0", taxPct: "0", notes: "", lines: [{ lineIndex: 0, qty: "6", price: "200" }], ...o });
const pay = (o = {}) => ({ amount: "1200", date: "2026-12-10", method: "Bank transfer", reference: "TT-1", note: "", ...o });
const received = (o) => ({ lineIndex: 0, accepted: "", damaged: "", rejected: "", excess: "", missing: "", remarks: "", ...o });

async function setup(role = "owner") {
	const h = await createHarness({ role });
	const flour = await h.svc.inventory.saveInventoryItem({ name: "Flour", sku: "", type: "Ingredient", unit: "kg", qty: "0", reorder: "0", cost: "200", supplier: "" });
	const s = await h.svc.purchasing.saveSupplier({ name: "Ceylon Mills" });
	const po = await h.svc.purchasing.savePurchaseOrder({ id: "", supplierId: s.id, orderDate: "2026-12-01", expectedDate: "", locationId: "loc-main", deliveryNote: "", notes: "", discountPct: "0", taxPct: "0", lines: [{ itemId: flour.id, description: "Flour", qty: "10", unit: "kg", price: "200" }] }, true);
	await h.svc.purchasing.setPurchaseStatus(po.id, "approved");
	await h.svc.purchasing.receiveGoods(po.id, { receivedDate: "2026-12-05", notes: "", lines: [received({ accepted: "6", damaged: "1", remarks: "Torn" })] });
	return { h, po };
}

describe("checking an invoice", () => {
	let h;
	let po;
	beforeEach(async () => ({ h, po } = await setup()));

	it("matches when it bills the accepted goods at the agreed price", async () => {
		const i = await h.svc.purchasing.saveSupplierInvoice(inv(po.id));
		expect(i).toMatchObject({ number: "SINV-0001", status: "matched", total: 1200, expectedTotal: 1200, flags: [] });
	});

	it("flags billing more than was accepted (damaged goods are not billable)", async () => {
		const i = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { lines: [{ lineIndex: 0, qty: "7", price: "200" }] }));
		expect(i.status).toBe("flagged");
		expect(i.flags[0]).toMatch(/billed 7 but only 6 accepted/);
	});

	it("flags a price other than the agreed one", async () => {
		const i = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { lines: [{ lineIndex: 0, qty: "6", price: "220" }] }));
		expect(i.status).toBe("flagged");
		expect(i.flags[0]).toMatch(/billed at 220, agreed 200/);
		expect(i.totalDiff).toBe(120);
	});

	it("flags a different tax even when lines agree, and does not flag billing less than accepted", async () => {
		const less = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { supplierInvoiceNo: "INV-78", lines: [{ lineIndex: 0, qty: "4", price: "200" }] }));
		expect(less.status).toBe("matched");
		const taxed = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { supplierInvoiceNo: "INV-79", taxPct: "10", lines: [{ lineIndex: 0, qty: "2", price: "200" }] }));
		expect(taxed.status).toBe("flagged");
		expect(taxed.flags[0]).toMatch(/total differs/);
	});

	it("counts goods already invoiced, but not a disputed invoice", async () => {
		const first = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { lines: [{ lineIndex: 0, qty: "4", price: "200" }] }));
		const second = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { supplierInvoiceNo: "INV-78", lines: [{ lineIndex: 0, qty: "4", price: "200" }] }));
		expect(second.status).toBe("flagged");
		expect(second.flags[0]).toMatch(/only 2 accepted/);
		await h.svc.purchasing.reviewSupplierInvoice(first.id, "disputed");
		const third = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { supplierInvoiceNo: "INV-79", lines: [{ lineIndex: 0, qty: "4", price: "200" }] }));
		expect(third.status).toBe("flagged"); // the second invoice still holds 4 of the 6
	});

	it("validates before saving", async () => {
		await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { supplierInvoiceNo: " " }));
		expect(h.lastAlert()).toMatch(/invoice number/);
		await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { lines: [{ lineIndex: 0, qty: "0", price: "200" }] }));
		expect(h.lastAlert()).toMatch(/at least one line/);
		await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { dueDate: "2026-12-01" }));
		expect(h.lastAlert()).toMatch(/due date/);
		await h.svc.purchasing.saveSupplierInvoice(inv(po.id));
		await h.svc.purchasing.saveSupplierInvoice(inv(po.id));
		expect(h.lastAlert()).toMatch(/already recorded/);
		expect(h.data().supplierInvoices).toHaveLength(1);
	});
});

describe("review and payment", () => {
	let h;
	let po;
	beforeEach(async () => ({ h, po } = await setup()));

	it("a flagged invoice cannot be paid until it is approved", async () => {
		const i = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { lines: [{ lineIndex: 0, qty: "7", price: "200" }] }));
		await h.svc.purchasing.recordSupplierPayment(i.id, pay({ amount: "100" }));
		expect(h.lastAlert()).toMatch(/must be approved for payment first/);
		expect(h.data().supplierPayments).toHaveLength(0);
		await h.svc.purchasing.reviewSupplierInvoice(i.id, "approved");
		const p = await h.svc.purchasing.recordSupplierPayment(i.id, pay({ amount: "100" }));
		expect(p).toMatchObject({ number: "PAY-0001", amount: 100 });
		expect(h.data().supplierInvoices[0].history.map((x) => x.status)).toEqual(["flagged", "approved"]);
	});

	it("takes part payments, refuses overpaying, and shows what is owing", async () => {
		const i = await h.svc.purchasing.saveSupplierInvoice(inv(po.id));
		await h.svc.purchasing.recordSupplierPayment(i.id, pay({ amount: "500" }));
		await h.svc.purchasing.recordSupplierPayment(i.id, pay({ amount: "800" }));
		expect(h.lastAlert()).toMatch(/Only 700 is still owing/);
		const row = h.data().supplierInvoices[0];
		const payments = h.data().supplierPayments;
		expect(balanceOf(row, payments)).toBe(700);
		expect(paymentState(row, payments, "2026-12-25")).toEqual({ label: "Partly paid", overdue: true });
		await h.svc.purchasing.recordSupplierPayment(i.id, pay({ amount: "700" }));
		expect(paymentState(row, h.data().supplierPayments, "2026-12-25")).toEqual({ label: "Paid", overdue: false });
	});

	it("a disputed invoice cannot be paid, and a paid one cannot be disputed", async () => {
		const a = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { lines: [{ lineIndex: 0, qty: "3", price: "200" }] }));
		await h.svc.purchasing.reviewSupplierInvoice(a.id, "disputed");
		await h.svc.purchasing.recordSupplierPayment(a.id, pay({ amount: "100" }));
		expect(h.lastAlert()).toMatch(/disputed/);
		const b = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { supplierInvoiceNo: "INV-80", lines: [{ lineIndex: 0, qty: "3", price: "200" }] }));
		await h.svc.purchasing.recordSupplierPayment(b.id, pay({ amount: "100" }));
		await h.svc.purchasing.reviewSupplierInvoice(b.id, "disputed");
		expect(h.lastAlert()).toMatch(/cannot be disputed/);
	});
});

describe("who may review and pay", () => {
	const as = (h, role) => void (h.session.user = { id: "u-" + role, name: role, role });

	it("an accountant can pay but not approve", async () => {
		const { h, po } = await setup();
		const clean = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { supplierInvoiceNo: "INV-90", lines: [{ lineIndex: 0, qty: "1", price: "200" }] }));
		const flagged = await h.svc.purchasing.saveSupplierInvoice(inv(po.id, { lines: [{ lineIndex: 0, qty: "7", price: "200" }] }));
		as(h, "accountant");
		await h.svc.purchasing.reviewSupplierInvoice(flagged.id, "approved");
		expect(h.lastAlert()).toMatch(/permission to approve/);
		expect(await h.svc.purchasing.recordSupplierPayment(clean.id, pay({ amount: "100" }))).toBeTruthy();
	});

	it("a cashier can neither approve nor pay", async () => {
		const { h, po } = await setup();
		const i = await h.svc.purchasing.saveSupplierInvoice(inv(po.id));
		as(h, "cashier");
		await h.svc.purchasing.recordSupplierPayment(i.id, pay({ amount: "100" }));
		expect(h.lastAlert()).toMatch(/permission to record supplier payments/);
		await h.svc.purchasing.reviewSupplierInvoice(i.id, "disputed");
		expect(h.lastAlert()).toMatch(/permission to approve/);
		expect(h.data().supplierPayments).toHaveLength(0);
	});
});
