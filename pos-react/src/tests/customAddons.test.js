/**
 * Custom add-ons on cart lines (checkout.customAddons): pricing, keys, saving with the sale, tickets/receipts and the report.
 */
import { describe, expect, it } from "vitest";
import { addConfiguredLine, addonError, cartTotals, setLineAddons } from "../domain/cart";
import { buildReport } from "../domain/reportBuilders";
import { kotHtml, receiptText } from "../services/printing/documents";
import { FEATURE_MAP } from "../config/features";
import { addProduct, createHarness, noDiscount, openShift } from "./harness";

const tea = { id: "p1", name: "Tea", price: 200 };
const size = [{ groupId: "g1", groupName: "Size", optionName: "Large", price: 50 }];

describe("custom add-ons in the cart", () => {
	it("add their price to the item, on top of modifiers, and the order total follows", () => {
		let cart = addConfiguredLine([], tea, size);
		cart = setLineAddons(cart, cart[0].key, [{ name: "Extra honey", price: 30 }]);
		expect(cart[0].price).toBe(280);
		expect(cart[0].addons).toEqual([{ name: "Extra honey", price: 30 }]);
		cart = [{ ...cart[0], qty: 2 }];
		expect(cartTotals(cart, noDiscount, {}, false).total).toBe(560);
	});
	it("a line with add-ons is kept apart: the next tap starts a plain line", () => {
		let cart = addConfiguredLine([], tea, []);
		cart = setLineAddons(cart, cart[0].key, [{ name: "Ginger", price: 20 }]);
		cart = addConfiguredLine(cart, tea, []);
		expect(cart.map((l) => [l.price, l.qty])).toEqual([[220, 1], [200, 1]]);
	});
	it("edit and remove: removing the last add-on reprices and merges back into the plain line", () => {
		let cart = addConfiguredLine([], tea, []);
		cart = setLineAddons(cart, cart[0].key, [{ name: "Ginger", price: 20 }]);
		const key = cart[0].key;
		cart = setLineAddons(cart, key, [{ name: "Ginger", price: 25 }]);
		expect(cart[0]).toMatchObject({ key, price: 225 });
		cart = addConfiguredLine(cart, tea, []);
		cart = setLineAddons(cart, key, []);
		expect(cart).toHaveLength(1);
		expect(cart[0]).toMatchObject({ price: 200, qty: 2 });
	});
	it("editing modifiers keeps the add-ons in the price", () => {
		let cart = setLineAddons(addConfiguredLine([], tea, []), "p1|", [{ name: "Ginger", price: 20 }]);
		cart = addConfiguredLine(cart, tea, size, cart[0].key);
		expect(cart[0].price).toBe(270);
		expect(cart[0].addons).toHaveLength(1);
	});
	it("needs a name and a price of 0 or more", () => {
		expect(addonError({ name: " ", price: 5 })).toMatch(/name/);
		expect(addonError({ name: "X", price: NaN })).toMatch(/price/);
		expect(addonError({ name: "X", price: -1 })).toMatch(/price/);
		expect(addonError({ name: "Gift wrap", price: 0 })).toBe("");
	});
	it("is a switch in the admin portal, off by default", () => {
		expect(FEATURE_MAP["checkout.customAddons"]).toMatchObject({ group: "checkout", default: false, core: false });
	});
});

describe("custom add-ons after the sale", () => {
	it("are saved with the sale, printed on the kitchen ticket and receipt, and reported apart from modifiers", async () => {
		const h = await createHarness();
		await openShift(h);
		const p = await addProduct(h, { name: "Burger", price: "1000", cost: "300", type: "Service" });
		let cart = addConfiguredLine([], { ...p, price: 1000 }, []);
		cart = setLineAddons(cart, cart[0].key, [{ name: "Extra cheese", price: 150 }]);
		const done = await h.svc.sales.completeSale({ cart, discount: noDiscount, payment: "Card", orderChannel: "Dine-in" });
		const sale = h.data().sales.find((s) => s.id === done.sale.id);
		const saved = sale.lines.find((l) => l.name === "Burger");
		expect(saved).toMatchObject({ price: 1150, addons: [{ name: "Extra cheese", price: 150 }] });

		expect(kotHtml(sale, { autoPrint: false })).toMatch(/Add-on: Extra cheese \(\+LKR 150\.00\)/);
		expect(receiptText(sale, { settings: h.data().settings })).toMatch(/Add-on: Extra cheese/);

		const ctx = { range: { from: sale.date, to: sale.date }, sales: [sale], users: [] };
		const r = buildReport("menu", "custom-addon-sales", ctx);
		expect(r.rows).toEqual([{ name: "Extra cheese", parent: "Burger", qty: 1, sales: 150 }]);
		expect(buildReport("menu", "modifier-sales", ctx).rows).toEqual([]);
	});
});
