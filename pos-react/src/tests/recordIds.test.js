import { afterEach, describe, expect, it, vi } from "vitest";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { mergeList } from "../services/sync/merge";

afterEach(() => vi.restoreAllMocks());

describe("record ids", () => {
	it("keeps two open orders saved in the same millisecond apart", async () => {
		const h = await createHarness({ settings: { businessType: "restaurant" } });
		const p = await addProduct(h);
		vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
		const a = await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, orderChannel: "Takeaway" });
		const b = await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, orderChannel: "Dine-in" });
		expect(a.id).not.toBe(b.id);
		expect(h.data().openOrders.map((o) => o.orderChannel).sort()).toEqual(["Dine-in", "Takeaway"]);
		// saving an order again keeps its id
		const again = await h.svc.sales.saveOpenOrder({ cart: [line(p, 2)], discount: noDiscount, orderChannel: "Takeaway", openOrderId: a.id });
		expect(again.id).toBe(a.id);
		expect(h.data().openOrders).toHaveLength(2);
	});

	it("differs between two registers creating a record at the same moment", async () => {
		vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
		const random = vi.spyOn(Math, "random");
		const register = async (value) => {
			vi.resetModules(); // a register of its own: its counter starts again
			random.mockReturnValue(value);
			return (await import("../services/pos/common")).newId("ord");
		};
		const one = await register(0.1);
		const two = await register(0.7);
		expect(one).not.toBe(two);
		for (const id of [one, two]) expect(id).toMatch(/^ord\d{20}$/);
	});

	it("keeps the sales of two registers that complete at the same moment", async () => {
		const [one, two] = [await createHarness(), await createHarness()];
		const products = [await addProduct(one), await addProduct(two)];
		vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
		const random = vi.spyOn(Math, "random");
		const sell = async (h, p, value) => {
			random.mockReturnValue(value);
			return (await h.svc.sales.completeSale({ cart: [line(p)], discount: noDiscount, payment: "Card" })).sale;
		};
		const a = await sell(one, products[0], 0.1);
		const b = await sell(two, products[1], 0.7);
		expect(a.id).not.toBe(b.id);
		expect(mergeList([a], [b])).toHaveLength(2); // the cloud keeps one row per id
		// still digits only, and small enough to survive being read as a number
		for (const { id } of [a, b]) expect(String(Number(id))).toBe(id);
		expect(Number.isSafeInteger(Number(a.id))).toBe(true);
	});

	it("never repeats a sale id on one register, even if time and chance repeat", async () => {
		const h = await createHarness();
		const p = await addProduct(h);
		vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
		vi.spyOn(Math, "random").mockReturnValue(0.5);
		for (let i = 0; i < 3; i++) await h.svc.sales.completeSale({ cart: [line(p)], discount: noDiscount, payment: "Card" });
		expect(new Set(h.data().sales.map((x) => x.id)).size).toBe(3);
	});
});
