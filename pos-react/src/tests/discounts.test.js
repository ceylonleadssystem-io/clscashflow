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

import { receiptText } from "../services/printing/documents";
import { discountLabel } from "../domain/discounts";

describe("discounts on the receipt and in the report", () => {
	const sale = (id, discount, extra = {}) => ({ id, receipt: "ORD-" + id, date: "2026-11-30", createdAt: `2026-11-30T1${id}:00:00Z`, status: "completed", staffId: "c", total: 80, discount, lines: [{ name: "Tea", price: 100, qty: 1 }, { name: "Order Discount", code: "DISC", price: -20, qty: 1, isDiscount: true }], ...extra });
	const users = [{ id: "c", name: "Nimal" }];
	it("labels a percentage and a fixed discount", () => {
		expect(discountLabel({ type: "percent", value: 20, reason: "Staff meal" })).toBe("Staff meal (20%)");
		expect(discountLabel({ type: "fixed", value: 20, reason: "Complaint" })).toBe("Complaint");
		expect(discountLabel({ type: "percent", value: 20 })).toBe("");
	});
	it("prints the reason under the discount line, and nothing extra without one", () => {
		const lines = (s) => receiptText(s).split("\n").map((l) => l.trim().replace(/\s+/g, " "));
		const out = lines(sale("1", { type: "percent", value: 20, reason: "Staff meal" }, { payment: "Card" }));
		const from = out.indexOf("Gross total LKR 100.00");
		expect(out.slice(from, from + 5)).toEqual(["Gross total LKR 100.00", "Order Discount LKR -20.00", "Reason: Staff meal (20%)", "TOTAL LKR 80.00", "Paid by Card"]);
		expect(out.filter((l) => l.includes("Order Discount"))).toHaveLength(1); // not repeated among the items
		const plain = lines(sale("2", { type: "percent", value: 0 }, { total: 100, lines: [{ name: "Tea", price: 100, qty: 1 }] }));
		expect(plain).toContain("Gross total LKR 100.00");
		expect(plain.join(" ")).not.toMatch(/Discount|Reason:/);
	});
	it("lists each payment of a split bill with its type and amount", () => {
		const payments = [{ method: "Cash", amount: 50, paid: true }, { method: "Card", amount: 30, paid: true }];
		const out = receiptText(sale("1", { type: "percent", value: 20 }, { payment: "Split", payments, cashTendered: 100, changeGiven: 50 })).split("\n").map((l) => l.trim().replace(/\s+/g, " "));
		const from = out.indexOf("TOTAL LKR 80.00");
		expect(out.slice(from + 1, from + 5)).toEqual(["Paid by Cash LKR 50.00", "Paid by Card LKR 30.00", "Cash received LKR 100.00", "Change LKR 50.00"]);
		expect(out.join(" ")).not.toContain("Paid by Split");
		const noCash = receiptText(sale("3", {}, { payment: "Split", payments: [{ method: "Card", amount: 80 }], cashTendered: 80, changeGiven: 0 }));
		expect(noCash).not.toMatch(/Cash received|Change/);
		const long = receiptText(sale("2", {}, { payment: "Split", payments: [{ method: "A Very Long Delivery Partner Name", amount: 80 }] }));
		expect(long.split("\n").every((l) => l.length <= 46)).toBe(true);
		expect(long).toContain("Name");
	});
	it("reports receipt, type, user, approver, discount and bill total", () => {
		const sales = [sale("1", { type: "percent", value: 20, reason: "Staff meal" }), sale("2", { type: "fixed", value: 20, reason: "Complaint", approvedBy: "Owner" }), sale("3", { type: "percent", value: 0 }, { lines: [{ name: "Tea", price: 80, qty: 1 }] })];
		const report = buildReport("transactions", "discounts-comps", { range: { from: "2026-11-30", to: "2026-11-30" }, sales, users });
		expect(report.rows.map((r) => [r.receipt, r.type, r.employee, r.approved, r.amount, r.total])).toEqual([
			["ORD-2", "Complaint", "Nimal", "Owner", 20, 80],
			["ORD-1", "Staff meal (20%)", "Nimal", "Nimal (no approval needed)", 20, 80],
		]);
		expect(report.totals).toEqual({ amount: 40, total: 160 });
	});
});
