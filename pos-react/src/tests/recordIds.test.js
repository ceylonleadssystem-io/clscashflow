import { afterEach, describe, expect, it, vi } from "vitest";
import { addProduct, createHarness, line, noDiscount } from "./harness";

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
});
