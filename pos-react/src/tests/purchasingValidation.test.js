/**
 * Tests for the field-by-field rules behind the purchasing forms: what each field says is wrong, and that clean forms have no errors.
 */
import { describe, it, expect } from "vitest";
import { hasErrors, poFieldErrors, receiptFieldErrors, supplierFieldErrors } from "../domain/purchasing";
import { invoiceFieldErrors, paymentFieldErrors } from "../domain/supplierBilling";

describe("supplier form", () => {
	const others = [{ id: "s1", name: "Ceylon Mills" }];
	it("needs a name that is not already used", () => {
		expect(supplierFieldErrors({ name: " " }, others).name).toMatch(/supplier's name/);
		expect(supplierFieldErrors({ name: "ceylon mills" }, others).name).toMatch(/already in the supplier list/);
		expect(supplierFieldErrors({ id: "s1", name: "Ceylon Mills" }, others)).toEqual({});
		expect(supplierFieldErrors({ name: "x".repeat(81) }, []).name).toMatch(/too long/);
	});
	it("checks the phone and email only when given", () => {
		expect(hasErrors(supplierFieldErrors({ name: "A", phone: "", email: "" }))).toBe(false);
		expect(supplierFieldErrors({ name: "A", phone: "12" }).phone).toMatch(/too short/);
		expect(supplierFieldErrors({ name: "A", email: "nope" }).email).toMatch(/valid email/);
		expect(hasErrors(supplierFieldErrors({ name: "A", phone: "077 123 4567", email: "a@b.lk" }))).toBe(false);
	});
});

describe("purchase order form", () => {
	const ok = { supplierId: "s1", orderDate: "2026-12-01", expectedDate: "2026-12-05", discountPct: "", taxPct: "", lines: [{ description: "Flour", qty: "2", price: "10" }] };
	it("is clean when complete, ignoring a blank extra line", () => {
		expect(hasErrors(poFieldErrors(ok))).toBe(false);
		expect(hasErrors(poFieldErrors({ ...ok, lines: [...ok.lines, { description: "", qty: "", price: "" }] }))).toBe(false);
	});
	it("says which field is wrong", () => {
		const e = poFieldErrors({ ...ok, supplierId: "", expectedDate: "2026-11-01", discountPct: "120", lines: [{ description: "", qty: "0", price: "-1" }] });
		expect(e).toMatchObject({ supplierId: expect.any(String), expectedDate: expect.stringMatching(/before the order date/), discountPct: expect.stringMatching(/0 and 100/) });
		expect(e.lines[0]).toEqual({ description: "Enter a description.", qty: "Quantity must be greater than zero.", price: "Unit price cannot be negative." });
		expect(poFieldErrors({ ...ok, lines: [{ description: "", qty: "", price: "" }] }).items).toMatch(/at least one item/);
	});
});

describe("delivery form", () => {
	const progress = [{ outstanding: 4 }, { outstanding: 2 }];
	const line = (lineIndex, o) => ({ lineIndex, accepted: "", damaged: "", rejected: "", excess: "", missing: "", remarks: "", ...o });
	it("flags the line that is wrong, not the others", () => {
		const e = receiptFieldErrors([line(0, { accepted: "5" }), line(1, { accepted: "1", damaged: "1" })], progress);
		expect(e.lines[0].accepted).toMatch(/Only 4 is outstanding/);
		expect(e.lines[1].remarks).toMatch(/Add a remark/);
		expect(e.lines[1].accepted).toBeUndefined();
	});
	it("needs something delivered, and is clean when fine", () => {
		expect(receiptFieldErrors([line(0), line(1)], progress).general).toMatch(/at least one line/);
		expect(hasErrors(receiptFieldErrors([line(0, { accepted: "4" })], progress))).toBe(false);
	});
});

describe("invoice and payment forms", () => {
	const po = { supplierId: "s1" };
	const ok = { purchaseOrderId: "p1", supplierInvoiceNo: "INV-1", invoiceDate: "2026-12-01", dueDate: "2026-12-20", discountPct: "", taxPct: "", lines: [{ qty: "2", price: "10" }] };
	it("invoice: each field names its own problem", () => {
		expect(hasErrors(invoiceFieldErrors(ok, po, []))).toBe(false);
		const e = invoiceFieldErrors({ ...ok, supplierInvoiceNo: "", invoiceDate: "", lines: [{ qty: "0", price: "-2" }], taxPct: "200" }, undefined, []);
		expect(e).toMatchObject({ purchaseOrderId: expect.any(String), supplierInvoiceNo: expect.any(String), invoiceDate: expect.any(String), items: expect.any(String), taxPct: expect.any(String) });
		expect(e.lines[0].price).toMatch(/negative/);
		expect(invoiceFieldErrors({ ...ok, dueDate: "2026-11-01" }, po, []).dueDate).toMatch(/before the invoice date/);
		expect(invoiceFieldErrors(ok, po, [{ id: "x", supplierId: "s1", supplierInvoiceNo: "inv-1" }]).supplierInvoiceNo).toMatch(/already recorded/);
	});
	it("payment: amount and date, and an invoice that cannot be paid", () => {
		const inv = { id: "i1", total: 1000, status: "matched" };
		expect(hasErrors(paymentFieldErrors(inv, [], { amount: "500", date: "2026-12-10" }))).toBe(false);
		expect(paymentFieldErrors(inv, [], { amount: "", date: "" })).toMatchObject({ amount: expect.any(String), date: expect.any(String) });
		expect(paymentFieldErrors(inv, [{ invoiceId: "i1", amount: 800 }], { amount: "300", date: "2026-12-10" }).amount).toMatch(/Only 200/);
		expect(paymentFieldErrors({ ...inv, status: "flagged" }, [], { amount: "1", date: "2026-12-10" }).general).toMatch(/approved for payment/);
	});
});
