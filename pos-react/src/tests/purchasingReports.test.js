/**
 * Tests for the purchasing reports: what each one lists, which orders it leaves out and how it counts what is still to arrive.
 */
import { describe, it, expect } from "vitest";
import { buildReport } from "../domain/reportBuilders";
import { REPORT_GROUPS, visibleGroups } from "../domain/reportsCatalog";

const po = (id, o = {}) => ({ id, number: "PO-000" + id, supplierName: "Ceylon Mills", status: "approved", orderDate: "2026-12-01", expectedDate: "2026-12-05", locationId: "loc-main", total: 1000, lines: [{ description: "Flour", unit: "kg", qty: 10, price: 100 }, { description: "Sugar", unit: "kg", qty: 4, price: 50 }], ...o });
const grn = (id, poId, lines, o = {}) => ({ id, number: "GRN-000" + id, purchaseOrderId: poId, poNumber: "PO-000" + poId, supplierName: "Ceylon Mills", receivedDate: "2026-12-06", locationId: "loc-main", lines, ...o });
const ln = (lineIndex, description, o) => ({ lineIndex, description, unit: "kg", ordered: 10, accepted: 0, damaged: 0, rejected: 0, excess: 0, missing: 0, remarks: "", ...o });

const purchaseOrders = [
	po(1, { status: "partly_received" }),
	po(2, { status: "approved", expectedDate: "2026-12-20" }),
	po(3, { status: "received", orderDate: "2026-11-01" }),
	po(4, { status: "cancelled", total: 500 }),
	po(5, { status: "approved", locationId: "loc-galle" }),
];
const goodsReceipts = [
	grn(1, 1, [ln(0, "Flour", { accepted: 6, damaged: 2, remarks: "Torn bags" })]),
	grn(2, 3, [ln(0, "Flour", { ordered: 10, accepted: 10 }), ln(1, "Sugar", { ordered: 4, accepted: 4 })], { receivedDate: "2026-11-05" }),
];
const ctx = (o = {}) => ({ range: { from: "2026-12-01", to: "2026-12-31" }, locationId: "loc-main", purchaseOrders, goodsReceipts, today: "2026-12-10", ...o });
const run = (sub, c) => buildReport("purchasing", sub, ctx(c));

describe("purchasing reports", () => {
	it("is a report group, shown only when purchasing is on", () => {
		expect(REPORT_GROUPS.find((g) => g.key === "purchasing").subs).toHaveLength(6);
		expect(visibleGroups({ role: "owner", modules: {} }).some((g) => g.key === "purchasing")).toBe(false);
		expect(visibleGroups({ role: "owner", modules: { purchasing: true } }).some((g) => g.key === "purchasing")).toBe(true);
	});

	it("purchase orders: the period's orders at this location with their status", () => {
		const r = run("purchase-orders");
		expect(r.rows.map((x) => x.number)).toEqual(["PO-0004", "PO-0002", "PO-0001"]);
		expect(r.rows.find((x) => x.number === "PO-0001").status).toBe("Partly received");
		expect(r.cards[0].value).toBe(3);
		expect(run("purchase-orders", { locationId: "all" }).rows).toHaveLength(4);
	});

	it("pending deliveries: approved and partly received, oldest due first, with days late", () => {
		const r = run("pending-deliveries");
		expect(r.rows.map((x) => [x.number, x.late, x.outstanding])).toEqual([["PO-0001", 5, 8], ["PO-0002", 0, 14]]);
	});

	it("delivery progress: orders with deliveries and how much of each has arrived", () => {
		const r = run("delivery-progress", { range: { from: "2026-11-01", to: "2026-12-31" } });
		expect(r.rows.map((x) => [x.number, x.status, Math.round(x.done)])).toEqual([["PO-0001", "Partly received", 43], ["PO-0003", "Received", 100]]);
		expect(r.rows[0]).toMatchObject({ deliveries: 1, last: "2026-12-06" });
	});

	it("outstanding quantities: one row per line still to arrive, damaged goods stay outstanding", () => {
		const r = run("outstanding-quantities");
		expect(r.rows.filter((x) => x.number === "PO-0001").map((x) => [x.item, x.accepted, x.outstanding])).toEqual([["Flour", 6, 4], ["Sugar", 0, 4]]);
		expect(r.rows.some((x) => x.number === "PO-0003" || x.number === "PO-0005")).toBe(false);
	});

	it("damaged and rejected: only lines with a problem, in the period, with the remark", () => {
		expect(run("damaged-rejected").rows).toEqual([expect.objectContaining({ note: "GRN-0001", item: "Flour", damaged: 2, rejected: 0, remarks: "Torn bags" })]);
		expect(run("damaged-rejected", { range: { from: "2026-11-01", to: "2026-11-30" } }).rows).toHaveLength(0);
	});

	it("goods received: every line of every receipt in the period", () => {
		expect(run("goods-received").rows).toHaveLength(1);
		expect(run("goods-received", { range: { from: "2026-11-01", to: "2026-12-31" } }).rows).toHaveLength(3);
	});
});
