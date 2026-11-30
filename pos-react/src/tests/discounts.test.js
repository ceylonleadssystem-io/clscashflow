import { describe, expect, it } from "vitest";
import { CUSTOM, buildDiscount, discountSetup, reasonErrors } from "../domain/discounts";
import { mergeOrders } from "../domain/orders";
import { buildReport } from "../domain/reportBuilders";
import { can } from "../domain/access";
import { SYSTEM_PAGES } from "../domain/systemOptions";

const staff = { id: "r1", name: "Staff meal", percent: 20, approval: false };
const open = { id: "r2", name: "Complaint", percent: "", approval: true };

describe("discount reasons", () => {
	it("keeps only usable reasons and defaults custom approval to off", () => {
		expect(discountSetup({})).toEqual({ reasons: [], customApproval: false });
		expect(discountSetup({ discounts: { reasons: [staff, { id: "x", name: " " }], customApproval: true } })).toEqual({ reasons: [staff], customApproval: true });
	});
	it("validates the name and the optional percentage", () => {
		expect(reasonErrors({ name: "Comp", percent: "100" })).toEqual({});
		expect(reasonErrors({ name: "Comp", percent: "" })).toEqual({});
		for (const percent of ["0", "101", "-5", "abc"]) expect(reasonErrors({ name: "A", percent }).percent).toBeTruthy();
		expect(reasonErrors({ name: "" }).name).toBeTruthy();
		expect(reasonErrors({ name: "staff MEAL" }, [staff]).name).toBeTruthy();
		expect(reasonErrors({ name: "Custom" }).name).toBeTruthy();
	});
	it("applies a set percentage whatever was typed", () => {
		expect(buildDiscount(staff, "fixed", "5000")).toEqual({ discount: { type: "percent", value: 20, reason: "Staff meal" }, approval: false });
	});
	it("takes the typed value when the reason has no percentage", () => {
		expect(buildDiscount(open, "fixed", "1,250")).toEqual({ discount: { type: "fixed", value: 1250, reason: "Complaint" }, approval: true });
		for (const [type, value] of [["percent", "101"], ["fixed", "0"], ["fixed", ""], ["percent", "x"]]) expect(buildDiscount(open, type, value).error).toBeTruthy();
	});
	it("needs a typed reason for a custom discount", () => {
		expect(buildDiscount({ id: CUSTOM, name: "  ", approval: false }, "percent", "10").error).toMatch(/reason/);
		expect(buildDiscount({ id: CUSTOM, name: "Late food", approval: false }, "percent", "10").discount).toEqual({ type: "percent", value: 10, reason: "Late food" });
	});
	it("keeps the reason when open orders are merged", () => {
		const order = (id, discount) => ({ id, lines: [{ id: id + "l", name: "Tea", price: 100, qty: 1, modifiers: [] }], discount });
		const merged = mergeOrders(order("a", { type: "percent", value: 0 }), order("b", { type: "percent", value: 20, reason: "Staff meal", approvedBy: "Owner" }));
		expect(merged.target.discount).toMatchObject({ value: 20, reason: "Staff meal", approvedBy: "Owner", amount: 40 });
	});
	it("shows the reason in the discounts report", () => {
		const sale = { id: "1", receipt: "R1", date: "2026-11-30", createdAt: "2026-11-30T10:00:00Z", status: "completed", discount: { reason: "Staff meal" }, lines: [{ name: "Tea", price: 100, qty: 1 }, { name: "Order Discount", price: -20, qty: 1, isDiscount: true }], total: 80 };
		const report = buildReport("sales", "discounts", { range: { from: "2026-11-30", to: "2026-11-30" }, sales: [sale], users: [] });
		expect(JSON.stringify(report)).toContain("Staff meal");
	});
	it("lets managers and owners approve, not cashiers", () => {
		expect(can({ id: "m", role: "manager" }, "pos.discount.approve")).toBe(true);
		expect(can({ id: "c", role: "cashier" }, "pos.discount.approve")).toBe(false);
		expect(can({ id: "c", role: "cashier" }, "pos.discount")).toBe(true);
	});
	it("has a System Options page", () => {
		expect(SYSTEM_PAGES.map((p) => p.key)).toContain("discounts");
	});
});
