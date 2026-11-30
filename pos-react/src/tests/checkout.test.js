/**
 * Tests for the checkout workflow: cash and card sales, change, receipt numbering, discounts, stock and recipe
 * deduction, order e-mail, split bills, restaurant service charge, and open orders.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
vi.mock("../services/platform.service", async (orig) => ({ ...(await orig()), sendOrderEmail: vi.fn(async () => true) }));
import { sendOrderEmail } from "../services/platform.service";
import { addProduct, createHarness, line, noDiscount, openShift } from "./harness";
import { kotEscPos, kotTicketsHtml } from "../services/printing/documents";
import { cashPortion } from "../domain/sales";

const cash = (h, p, o = {}) => h.svc.sales.completeSale({ cart: [line(p, 2)], discount: noDiscount, payment: "Cash", cashTendered: "1000", ...o });

describe("checkout workflow", () => {
	let h, tea;
	beforeEach(async () => {
		sendOrderEmail.mockClear();
		h = await createHarness();
		tea = await addProduct(h);
	});

	it("refuses an empty cart", async () => {
		expect(await h.svc.sales.completeSale({ cart: [], discount: noDiscount, payment: "Cash" })).toBeNull();
	});

	it("requires an open register for cash", async () => {
		expect(await cash(h, tea)).toBeNull();
		expect(h.lastAlert()).toMatch(/Clock in to open your cash register/);
		expect(h.data().sales).toHaveLength(0);
	});

	it("requires the cash received and rejects too little", async () => {
		await openShift(h);
		expect(await cash(h, tea, { cashTendered: "" })).toBeNull();
		expect(h.lastAlert()).toMatch(/Enter the cash received/);
		expect(await cash(h, tea, { cashTendered: "100" })).toBeNull();
		expect(h.lastAlert()).toMatch(/less than the amount due/);
	});

	it("completes a cash sale, gives change and updates the register", async () => {
		await openShift(h);
		const res = await cash(h, tea);
		expect(res.sale.total).toBe(500);
		expect(res.sale.profit).toBe(300);
		expect(res.sale.changeGiven).toBe(500);
		expect(res.sale.receipt).toMatch(/^ORD-/);
		const shift = h.data().cashShifts[0];
		expect(shift.netCashSales).toBe(500);
		expect(h.data().sales).toHaveLength(1);
		expect(h.data().sales[0].lines[0].name).toBe("Milk Tea");
	});

	it("numbers receipts sequentially", async () => {
		await openShift(h);
		const a = await cash(h, tea);
		const b = await cash(h, tea);
		expect(a.sale.receipt).not.toBe(b.sale.receipt);
		expect(h.data().meta.nextOrderSequence).toBe(3);
	});

	it("accepts card payment without a register", async () => {
		const res = await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Card" });
		expect(res.sale.payment).toBe("Card");
		expect(res.sale.cashDue).toBeUndefined();
	});

	it("applies a percentage discount as its own line", async () => {
		const res = await h.svc.sales.completeSale({ cart: [line(tea, 2)], discount: { type: "percent", value: 10 }, payment: "Card" });
		expect(res.sale.total).toBe(450);
		expect(res.sale.discount.amount).toBe(50);
		expect(res.sale.lines.some((l) => l.isDiscount)).toBe(true);
	});

	it("ignores discounts when the feature is switched off", async () => {
		const off = await createHarness({ features: { "checkout.discounts": false } });
		const p = await addProduct(off);
		const res = await off.svc.sales.completeSale({ cart: [line(p, 2)], discount: { type: "percent", value: 50 }, payment: "Card" });
		expect(res.sale.total).toBe(500);
	});

	it("requires a real location", async () => {
		h.session.locationId = "all";
		expect(await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Card" })).toBeNull();
		expect(h.lastAlert()).toMatch(/real POS location/);
	});

	it("blocks overselling tracked stock and deducts on sale", async () => {
		const tracked = await addProduct(h, { name: "Bun", type: "Product" });
		const row = h.data().inventory.find((i) => i.productId === tracked.id);
		expect(row.qty).toBe(0);
		expect(await h.svc.sales.completeSale({ cart: [line(tracked, 1)], discount: noDiscount, payment: "Card" })).toBeNull();
		await h.svc.inventory.adjustStock(row.id, 3, "Stock received", "");
		expect(await h.svc.sales.completeSale({ cart: [line(tracked, 4)], discount: noDiscount, payment: "Card" })).toBeNull();
		expect(h.lastAlert()).toMatch(/only 3 in stock/);
		const ok = await h.svc.sales.completeSale({ cart: [line(tracked, 2)], discount: noDiscount, payment: "Card" });
		expect(ok.sale.productStockDeducted).toBe(true);
		expect(h.data().inventory.find((i) => i.id === row.id).qty).toBe(1);
		expect(h.data().stockMovements.some((m) => m.reason === "Product sold")).toBe(true);
	});

	it("deducts recipe ingredients and blocks when one is short", async () => {
		const milk = await h.svc.inventory.saveInventoryItem({ name: "Milk", sku: "", type: "Ingredient", unit: "ml", qty: "500", reorder: "100", cost: "1", supplier: "" });
		const rec = await addProduct(h, { name: "Latte", recipe: [{ itemId: milk.id, qty: 200 }] });
		await h.svc.sales.completeSale({ cart: [line(rec, 2)], discount: noDiscount, payment: "Card" });
		expect(h.data().inventory.find((i) => i.id === milk.id).qty).toBe(100);
		expect(await h.svc.sales.completeSale({ cart: [line(rec, 1)], discount: noDiscount, payment: "Card" })).toBeNull();
		expect(h.lastAlert()).toMatch(/Not enough Milk/);
	});

	it("selling an item reduces its own stock count and each of its ingredients by what one item uses", async () => {
		const latte = await addProduct(h, { name: "Café Latte", price: 850, cost: 200 });
		const own = h.data().inventory.find((i) => i.productId === latte.id) || (await h.svc.inventory.saveInventoryItem({ name: "Café Latte", sku: "", type: "Sellable Product", unit: "each", qty: "0", reorder: "0", cost: "200", supplier: "", productId: latte.id }));
		await h.svc.inventory.adjustStock(own.id, 20, "Stock received", "");
		const coffee = await h.svc.inventory.saveInventoryItem({ name: "Ground coffee", sku: "", type: "Ingredient", unit: "g", qty: "1000", reorder: "100", cost: "3", supplier: "" });
		const milk = await h.svc.inventory.saveInventoryItem({ name: "Fresh milk", sku: "", type: "Ingredient", unit: "ml", qty: "5000", reorder: "500", cost: "1", supplier: "" });
		await h.svc.inventory.saveItemIngredients(latte.id, [{ itemId: coffee.id, perUnit: "18" }, { itemId: milk.id, perUnit: "220" }]);
		await h.svc.sales.completeSale({ cart: [line(h.data().products.find((x) => x.id === latte.id), 3)], discount: noDiscount, payment: "Card" });
		const qty = (name) => h.data().inventory.find((i) => i.name === name).qty;
		expect(h.data().inventory.find((i) => i.id === own.id).qty).toBe(17);
		expect(qty("Ground coffee")).toBe(946);
		expect(qty("Fresh milk")).toBe(4340);
	});

	it("emails the order itself (not a payment-received message)", async () => {
		const res = await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Card", wantsEmail: true, receiptEmail: "buyer@test.lk" });
		expect(sendOrderEmail).toHaveBeenCalledOnce();
		const arg = sendOrderEmail.mock.calls[0][0];
		expect(arg.to).toBe("buyer@test.lk");
		expect(arg.html).toContain("Milk Tea");
		expect(arg.html.toLowerCase()).not.toContain("payment received");
		expect(arg.variables).toMatchObject({ receipt_number: res.sale.receipt, order_number: res.sale.receipt, total: "LKR 250.00", payment_method: "Card", has_discount: "" });
		expect(arg.variables.orders).toEqual([expect.objectContaining({ name: "Milk Tea", quantity: "1", line_total: "LKR 250.00" })]);
		expect(h.data().sales[0].receiptSentAt).toBeTruthy();
		expect(res.sale.receiptEmail).toBe("buyer@test.lk");
	});

	it("rejects an invalid receipt email and keeps the sale when sending fails", async () => {
		expect(await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Card", wantsEmail: true, receiptEmail: "nope" })).toBeNull();
		sendOrderEmail.mockRejectedValueOnce(new Error("smtp down"));
		const res = await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Card", wantsEmail: true, receiptEmail: "a@b.lk" });
		expect(res.sale).toBeTruthy();
		expect(h.messages.notices.at(-1)).toMatch(/order e-mail failed/);
	});

	it("links the sale to the customer and enforces WhatsApp needs a phone", async () => {
		const c = await h.svc.customers.saveCustomer({ name: "Nimal", phone: "0771234567", email: "", company: "", address: "", tags: "", notes: "" });
		const res = await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Card", customerId: c.id });
		expect(res.sale.customerName).toBe("Nimal");
		expect(res.sale.customerPhone).toBe("0771234567");
		expect(await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Card", wantsWhatsApp: true })).toBeNull();
	});

	describe("split bill", () => {
		it("requires every share to be paid and a register for cash shares", async () => {
			const split = [{ method: "Card", amount: 125, paid: true }, { method: "Cash", amount: 125, paid: false }];
			expect((await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, splitPayments: split, cashTendered: "200" })).needsSplit).toBe(true);
			split[1].paid = true;
			expect(await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, splitPayments: split, cashTendered: "200" })).toBeNull();
			expect(h.lastAlert()).toMatch(/Clock in to open your cash register/);
		});
		it("stores the payments", async () => {
			await openShift(h);
			const split = [{ method: "Card", amount: 125, paid: true }, { method: "Cash", amount: 125, paid: true }];
			const res = await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, splitPayments: split, cashTendered: "200" });
			expect(res.sale.payment).toBe("Split");
			expect(res.sale.payments).toHaveLength(2);
			expect(res.sale.cashAmount).toBe(125);
			expect(res.sale.cashDue).toBe(125);
		});
		it("asks for and records no cash when no share is cash, even with Cash still selected", async () => {
			await openShift(h);
			const split = [{ method: "Card", amount: 125, paid: true }, { method: "Bank Transfer", amount: 125, paid: true }];
			// cashTendered is left over from before the bill was split
			const res = await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Cash", splitPayments: split, cashTendered: "250" });
			expect(res.sale.payment).toBe("Split");
			expect(res.sale.cashDue).toBeUndefined();
			expect(res.sale.cashTendered).toBeUndefined();
			expect(h.data().cashShifts[0].netCashSales || 0).toBe(0);
			expect((await h.svc.sales.completeSale({ cart: [line(tea)], discount: noDiscount, payment: "Cash", splitPayments: split, cashTendered: "" })).sale).toBeTruthy();
		});
		it("works out the cash to collect", () => {
			const shares = [{ method: "Cash", amount: 40 }, { method: "Card", amount: 60 }];
			expect(cashPortion("Cash", [], 100)).toBe(100);
			expect(cashPortion("Card", [], 100)).toBe(0);
			expect(cashPortion("Card", shares, 100)).toBe(40);
			expect(cashPortion("Cash", [shares[1]], 100)).toBe(0);
		});
	});

	describe("restaurant mode", () => {
		it("adds service charge and the order channel", async () => {
			const r = await createHarness({ settings: { businessType: "restaurant", serviceChargeEnabled: true, serviceChargeRate: 10, orderChannels: ["Dine-in", "Takeaway"] } });
			const p = await addProduct(r);
			const res = await r.svc.sales.completeSale({ cart: [line(p, 2)], discount: noDiscount, payment: "Card", orderChannel: "Takeaway" });
			expect(res.sale.serviceCharge.amount).toBe(50);
			expect(res.sale.total).toBe(550);
			expect(res.sale.orderChannel).toBe("Takeaway");
		});
	});
});

describe("open orders", () => {
	it("saves, updates, pays and voids an open order", async () => {
		const h = await createHarness({ settings: { businessType: "restaurant", orderChannels: ["Dine-in"] } });
		const p = await addProduct(h);
		await openShift(h);
		const o = await h.svc.sales.saveOpenOrder({ cart: [line(p, 1)], discount: noDiscount, orderChannel: "Dine-in", platformOrderId: "" });
		expect(h.data().openOrders[0].status).toBe("open");
		await h.svc.sales.saveOpenOrder({ cart: [line(p, 3)], discount: noDiscount, openOrderId: o.id, orderChannel: "Dine-in", platformOrderId: "" });
		expect(h.data().openOrders).toHaveLength(1);
		expect(h.data().openOrders[0].lines[0].qty).toBe(3);
		const paid = await h.svc.sales.completeSale({ cart: [line(p, 3)], discount: noDiscount, payment: "Cash", cashTendered: "1000", openOrderId: o.id });
		expect(paid.sale.receipt).toBe(o.orderNumber);
		expect(h.data().openOrders[0].status).toBe("paid");

		const o2 = await h.svc.sales.saveOpenOrder({ cart: [line(p, 1)], discount: noDiscount, orderChannel: "Dine-in", platformOrderId: "" });
		await h.svc.sales.voidOpenOrder(o2.id);
		expect(h.data().openOrders.find((x) => x.id === o2.id).status).toBe("voided");
	});
	it("refuses an empty open order and kitchen tickets outside food service", async () => {
		const h = await createHarness();
		const p = await addProduct(h);
		await h.svc.sales.saveOpenOrder({ cart: [], discount: noDiscount });
		expect(h.lastAlert()).toMatch(/Add at least one item/);
		await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true });
		expect(h.lastAlert()).toMatch(/Restaurant or Café/);
	});
	it("records a voided current order", async () => {
		const h = await createHarness();
		const p = await addProduct(h);
		expect(await h.svc.sales.voidCurrentOrder([line(p, 2)])).toBe(true);
		expect(h.data().voidOrders[0].total).toBe(500);
	});
});

describe("low stock approved by a manager (#163)", () => {
	let h;
	beforeEach(async () => {
		h = await createHarness();
		await openShift(h);
	});
	const milkAndLatte = async () => {
		const milk = await h.svc.inventory.saveInventoryItem({ name: "Milk", sku: "", type: "Ingredient", unit: "ml", qty: "100", reorder: "10", cost: "1", supplier: "" });
		const latte = await addProduct(h, { name: "Latte", recipe: [{ itemId: milk.id, qty: 200 }] });
		return { milk, latte };
	};

	it("a line a manager approved is not stopped at payment, and the stock shows as short", async () => {
		const { milk, latte } = await milkAndLatte();
		expect(await h.svc.sales.completeSale({ cart: [line(latte, 1)], discount: noDiscount, payment: "Card" })).toBeNull();
		const res = await h.svc.sales.completeSale({ cart: [{ ...line(latte, 1), stockOverride: "Owner" }], discount: noDiscount, payment: "Card" });
		expect(res.sale).toBeTruthy();
		expect(h.data().inventory.find((i) => i.id === milk.id).qty).toBe(-100);
	});

	it("an approved line does not excuse another line that is short", async () => {
		const { latte } = await milkAndLatte();
		const tracked = await addProduct(h, { name: "Bun", type: "Product", price: "100", stock: "1" });
		const row = h.data().inventory.find((i) => i.productId === tracked.id);
		expect(row).toBeTruthy();
		expect(await h.svc.sales.completeSale({ cart: [{ ...line(latte, 1), stockOverride: "Owner" }, line(tracked, 3)], discount: noDiscount, payment: "Card" })).toBeNull();
		expect(h.lastAlert()).toMatch(/only 1 in stock/);
	});

	it("the owner approves without a PIN, a manager's PIN approves, a wrong PIN does not, and every approval is logged", async () => {
		expect((await h.svc.sales.stockOverride({ name: "Latte", message: "Latte has only 0 in stock." })).name).toBe("Owner");
		expect((await h.svc.sales.stockOverride({ pin: "1234", name: "Latte", message: "x" })).name).toBe("Owner");
		expect(await h.svc.sales.stockOverride({ pin: "9999", name: "Latte", message: "x" })).toBeUndefined();
		expect(h.lastAlert()).toMatch(/PIN of a manager or owner/);
		const logged = h.data().locationAudit.filter((a) => a.action === "stock-override");
		expect(logged).toHaveLength(2);
		expect(logged[0].details).toMatch(/Latte sold with low stock .* approved by Owner/);
	});

	it("a cashier cannot approve it without a manager's PIN", async () => {
		const c = await createHarness({ role: "cashier" });
		expect(await c.svc.sales.stockOverride({ name: "Latte", message: "x" })).toBeUndefined();
		expect(c.lastAlert()).toMatch(/PIN of a manager or owner/);
	});
});

describe("order type reaches the kitchen (#170)", () => {
	it("a Takeaway order sent to the kitchen is queued and ticketed as Takeaway, and Dine-in stays Dine-in", async () => {
		const h = await createHarness({ settings: { businessType: "restaurant" } });
		const p = await addProduct(h, { name: "Roti", price: "60", cost: "10", category: "Food" });
		const take = await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Takeaway" });
		const dine = await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Dine-in" });
		expect(h.data().openOrders.find((o) => o.id === take.id).orderChannel).toBe("Takeaway");
		expect(h.data().openOrders.find((o) => o.id === dine.id).orderChannel).toBe("Dine-in");
		const tickets = h.data().kitchenTickets;
		expect(tickets.find((t) => t.orderId === take.id)).toMatchObject({ orderChannel: "Takeaway" });
		expect(tickets.find((t) => t.orderId === dine.id)).toMatchObject({ orderChannel: "Dine-in" });
	});

	it("the printed kitchen ticket and the ESC/POS ticket name the order type", () => {
		const ticket = { orderNumber: "ORD-1", orderChannel: "Takeaway", createdAt: new Date().toISOString(), lines: [{ qty: 1, name: "Roti", modifiers: [] }] };
		expect(kotTicketsHtml([ticket])).toContain("Takeaway");
		expect(new TextDecoder().decode(kotEscPos(ticket))).toContain("Takeaway");
		expect(kotTicketsHtml([{ ...ticket, orderChannel: "" }])).not.toContain("Takeaway");
	});
});
