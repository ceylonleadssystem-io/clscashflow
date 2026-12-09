/**
 * Tests for purchasing: order totals, validation, numbering, the status flow and who may approve.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { nextPoNumber, poTotals } from "../domain/purchasing";
import { createHarness } from "./harness";

const form = (o = {}) => ({ id: "", supplierId: "", orderDate: "2026-12-01", expectedDate: "2026-12-10", locationId: "loc-main", deliveryNote: "", notes: "", discountPct: "10", taxPct: "5", lines: [{ itemId: "", description: "Flour", qty: "10", unit: "kg", price: "200" }, { itemId: "", description: "Delivery", qty: "1", unit: "each", price: "500" }], ...o });

describe("purchase order maths", () => {
	it("takes the discount off first, then adds tax", () => {
		expect(poTotals([{ qty: 10, price: 200 }, { qty: 1, price: 500 }], 10, 5)).toEqual({ subtotal: 2500, discount: 250, tax: 112.5, total: 2362.5 });
	});
	it("numbers orders one after another", () => {
		expect(nextPoNumber([])).toBe("PO-0001");
		expect(nextPoNumber([{ number: "PO-0007" }, { number: "PO-0002" }])).toBe("PO-0008");
	});
});

describe("purchasing workflow", () => {
	let h;
	let supplier;
	beforeEach(async () => {
		h = await createHarness();
		supplier = await h.svc.purchasing.saveSupplier({ name: "Ceylon Mills", phone: "0771234567" });
	});

	it("rejects a nameless or duplicate supplier", async () => {
		await h.svc.purchasing.saveSupplier({ name: " " });
		expect(h.lastAlert()).toMatch(/supplier's name/);
		await h.svc.purchasing.saveSupplier({ name: "ceylon mills" });
		expect(h.lastAlert()).toMatch(/already in the supplier list/);
		expect(h.data().suppliers).toHaveLength(1);
	});

	it("validates an order before saving", async () => {
		await h.svc.purchasing.savePurchaseOrder(form({ supplierId: "" }));
		expect(h.lastAlert()).toMatch(/Choose a supplier/);
		await h.svc.purchasing.savePurchaseOrder(form({ supplierId: supplier.id, lines: [{ description: "Flour", qty: "0", price: "5" }] }));
		expect(h.lastAlert()).toMatch(/greater than zero/);
		await h.svc.purchasing.savePurchaseOrder(form({ supplierId: supplier.id, expectedDate: "2026-11-01" }));
		expect(h.lastAlert()).toMatch(/before the order date/);
		expect(h.data().purchaseOrders).toHaveLength(0);
	});

	it("saves a draft with totals, then submits, approves and keeps the history", async () => {
		const draft = await h.svc.purchasing.savePurchaseOrder(form({ supplierId: supplier.id }));
		expect(draft).toMatchObject({ number: "PO-0001", status: "draft", supplierName: "Ceylon Mills", total: 2362.5 });
		const edited = await h.svc.purchasing.savePurchaseOrder({ ...form({ supplierId: supplier.id }), id: draft.id, discountPct: "0", taxPct: "0" }, true);
		expect(edited).toMatchObject({ number: "PO-0001", status: "submitted", total: 2500 });
		await h.svc.purchasing.setPurchaseStatus(draft.id, "approved");
		const po = h.data().purchaseOrders[0];
		expect(po.status).toBe("approved");
		expect(po.history.map((x) => x.status)).toEqual(["draft", "submitted", "approved"]);
		await h.svc.purchasing.savePurchaseOrder({ ...form({ supplierId: supplier.id }), id: draft.id });
		expect(h.lastAlert()).toMatch(/can no longer be changed/);
	});

	it("only follows the status flow", async () => {
		const draft = await h.svc.purchasing.savePurchaseOrder(form({ supplierId: supplier.id }));
		await h.svc.purchasing.setPurchaseStatus(draft.id, "approved");
		expect(h.lastAlert()).toMatch(/cannot be approved/);
		await h.svc.purchasing.setPurchaseStatus(draft.id, "cancelled");
		expect(h.data().purchaseOrders[0].status).toBe("cancelled");
		await h.svc.purchasing.setPurchaseStatus(draft.id, "submitted");
		expect(h.data().purchaseOrders[0].status).toBe("cancelled");
	});
});

describe("who may approve", () => {
	it("a cashier cannot approve or reject, a manager can", async () => {
		const cashier = await createHarness({ role: "cashier" });
		const s = await cashier.svc.purchasing.saveSupplier({ name: "Ceylon Mills" });
		const po = await cashier.svc.purchasing.savePurchaseOrder(form({ supplierId: s.id }), true);
		await cashier.svc.purchasing.setPurchaseStatus(po.id, "approved");
		expect(cashier.lastAlert()).toMatch(/do not have permission/);
		expect(cashier.data().purchaseOrders[0].status).toBe("submitted");
		const manager = await createHarness({ role: "manager" });
		const m = await manager.svc.purchasing.saveSupplier({ name: "Ceylon Mills" });
		const mpo = await manager.svc.purchasing.savePurchaseOrder(form({ supplierId: m.id }), true);
		await manager.svc.purchasing.setPurchaseStatus(mpo.id, "approved");
		expect(manager.data().purchaseOrders[0].status).toBe("approved");
	});
});
