/**
 * Tests for purchasing: order totals, validation, numbering, the status flow and who may approve.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { nextPoNumber, poTotals, receivingProgress } from "../domain/purchasing";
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

describe("goods receiving", () => {
	let h;
	let po;
	let flour;
	const stock = () => h.data().inventory.find((i) => i.id === flour.id).qty;
	const grn = (o = {}) => ({ receivedDate: "2026-12-05", notes: "Delivery 88", lines: [{ lineIndex: 0, accepted: "", damaged: "", rejected: "", excess: "", missing: "", remarks: "" }], ...o });
	const line = (o) => ({ lineIndex: 0, accepted: "", damaged: "", rejected: "", excess: "", missing: "", remarks: "", ...o });
	beforeEach(async () => {
		h = await createHarness();
		flour = await h.svc.inventory.saveInventoryItem({ name: "Flour", sku: "", type: "Ingredient", unit: "kg", qty: "0", reorder: "0", cost: "200", supplier: "" });
		const s = await h.svc.purchasing.saveSupplier({ name: "Ceylon Mills" });
		const draft = await h.svc.purchasing.savePurchaseOrder(form({ supplierId: s.id, discountPct: "0", taxPct: "0", lines: [{ itemId: flour.id, description: "Flour", qty: "10", unit: "kg", price: "200" }, { itemId: "", description: "Delivery", qty: "1", unit: "each", price: "500" }] }), true);
		po = draft;
	});

	it("only takes goods against an approved order", async () => {
		await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "5" })] }));
		expect(h.lastAlert()).toMatch(/goods cannot be received/);
		expect(h.data().goodsReceipts).toHaveLength(0);
	});

	describe("after approval", () => {
		beforeEach(async () => void (await h.svc.purchasing.setPurchaseStatus(po.id, "approved")));

		it("refuses an empty delivery, too much accepted, and damage without a remark", async () => {
			await h.svc.purchasing.receiveGoods(po.id, grn());
			expect(h.lastAlert()).toMatch(/at least one line/);
			await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "11" })] }));
			expect(h.lastAlert()).toMatch(/Only 10 is outstanding/);
			await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "5", damaged: "2" })] }));
			expect(h.lastAlert()).toMatch(/Add a remark/);
			expect(h.data().goodsReceipts).toHaveLength(0);
			expect(stock()).toBe(0);
		});

		it("adds only accepted goods to stock; damaged goods stay outstanding", async () => {
			const r = await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "6", damaged: "2", remarks: "Torn bags", missing: "2" })] }));
			expect(r).toMatchObject({ number: "GRN-0001", poNumber: po.number });
			expect(stock()).toBe(6);
			expect(h.data().stockMovements[0]).toMatchObject({ reason: "Stock received", change: 6 });
			expect(h.data().stockMovements[0].note).toMatch(/GRN-0001/);
			expect(h.data().purchaseOrders[0].status).toBe("partly_received");
			expect(receivingProgress(h.data().purchaseOrders[0], h.data().goodsReceipts)[0]).toMatchObject({ accepted: 6, damaged: 2, missing: 2, outstanding: 4 });
		});

		it("a second delivery completes the order; a line with no stock item adds no stock", async () => {
			await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "6" })] }));
			await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "4" }), line({ lineIndex: 1, accepted: "1" })] }));
			expect(stock()).toBe(10);
			expect(h.data().purchaseOrders[0].status).toBe("received");
			expect(h.data().goodsReceipts.map((x) => x.number).sort()).toEqual(["GRN-0001", "GRN-0002"]);
			expect(h.data().stockMovements.filter((m) => m.reason === "Stock received")).toHaveLength(2);
		});

		it("is received when every line is delivered, and then takes no more goods", async () => {
			await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "10" }), line({ lineIndex: 1, accepted: "1" })] }));
			expect(h.data().purchaseOrders[0].status).toBe("received");
			await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "1" })] }));
			expect(h.lastAlert()).toMatch(/goods cannot be received/);
		});

		it("a partly received order can be closed by hand", async () => {
			await h.svc.purchasing.receiveGoods(po.id, grn({ lines: [line({ accepted: "3" })] }));
			await h.svc.purchasing.setPurchaseStatus(po.id, "received");
			expect(h.data().purchaseOrders[0].status).toBe("received");
		});
	});
});

describe("tax from the Settings list", () => {
	const taxes = [
		{ id: "vat", name: "VAT", isGroup: false, rate: 18, memberTaxIds: [], status: "active" },
		{ id: "levy", name: "Levy", isGroup: false, rate: 2, memberTaxIds: [], status: "active" },
		{ id: "both", name: "VAT + Levy", isGroup: true, rate: 0, memberTaxIds: ["vat", "levy"], status: "active" },
		{ id: "old", name: "Old tax", isGroup: false, rate: 5, memberTaxIds: [], status: "inactive" },
	];
	const one = (o) => form({ discountPct: "", taxPct: "", lines: [{ itemId: "", description: "Flour", qty: "10", unit: "kg", price: "100" }], ...o });
	let h;
	let supplier;
	beforeEach(async () => {
		h = await createHarness({ settings: { taxes } });
		supplier = await h.svc.purchasing.saveSupplier({ name: "Ceylon Mills" });
	});

	it("takes the rate from the chosen tax and remembers which tax it was", async () => {
		const po = await h.svc.purchasing.savePurchaseOrder(one({ supplierId: supplier.id, taxId: "vat", taxPct: "99" }));
		expect(po).toMatchObject({ taxId: "vat", taxName: "VAT", taxPct: 18, tax: 180, total: 1180 });
		expect(h.data().purchaseOrders[0]).toMatchObject({ taxId: "vat", taxName: "VAT", taxPct: 18 });
	});

	it("a tax group adds its member rates", async () => {
		const po = await h.svc.purchasing.savePurchaseOrder(one({ supplierId: supplier.id, taxId: "both" }));
		expect(po).toMatchObject({ taxPct: 20, total: 1200 });
	});

	it("no tax means no tax, a custom rate uses the typed one, and an inactive tax is refused", async () => {
		expect(await h.svc.purchasing.savePurchaseOrder(one({ supplierId: supplier.id, taxId: "", taxPct: "7" }))).toMatchObject({ taxPct: 0, taxId: "" });
		expect(await h.svc.purchasing.savePurchaseOrder(one({ supplierId: supplier.id, taxId: "custom", taxPct: "7" }))).toMatchObject({ taxPct: 7, taxId: "" });
		await h.svc.purchasing.savePurchaseOrder(one({ supplierId: supplier.id, taxId: "old" }));
		expect(h.lastAlert()).toMatch(/no longer active/);
		expect(h.data().purchaseOrders).toHaveLength(2);
	});

	it("a business with no taxes set up keeps typing the rate", async () => {
		const plain = await createHarness();
		const s = await plain.svc.purchasing.saveSupplier({ name: "Mills" });
		expect(await plain.svc.purchasing.savePurchaseOrder(one({ supplierId: s.id, taxPct: "5" }))).toMatchObject({ taxPct: 5, total: 1050 });
	});
});
