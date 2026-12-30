/** The readable tables (netlify/lib/readable-tables.js) against sales made by the real POS code: the columns must add up like the reports. */
import { createRequire } from "node:module";
import { expect, it } from "vitest";
import { addProduct, createHarness, line, openShift } from "./harness";
import { snapshotToPayload } from "../services/sync/payload";
import { cleanTaxRules } from "../domain/taxes";
import { saleFigures } from "../domain/reportBuilders";

const { rowsOf } = createRequire(import.meta.url)("../../../netlify/lib/readable-tables.js");

it("a sale's columns add up to its total and match the reports", async () => {
	const h = await createHarness({ settings: { business: "Sample Cafe", businessType: "restaurant", taxes: [{ id: "vat", name: "VAT", rate: 18, status: "active" }], taxRules: [cleanTaxRules({ defaultTaxId: "vat" })], serviceChargeEnabled: true, serviceChargeRate: 10 } });
	await openShift(h);
	const tea = await addProduct(h);
	const bun = await addProduct(h, { name: "Fish Bun", category: "Bakery", price: "120", cost: "60" });
	const sell = async (cart, payment, more) => (await h.svc.sales.completeSale({ cart, discount: { type: "percent", value: 0 }, payment, serviceOverride: true, cashTendered: 5000, ...more })).sale;
	await sell([line(tea, 2), line(bun, 3)], "Card", { discount: { type: "percent", value: 10 } });
	const refunded = await sell([line(tea, 1)], "Cash");
	await sell([line(bun, 5)], "Cash");
	await h.svc.sales.reverseSale({ saleId: refunded.id, type: "refund", reason: "Wrong item" });
	const payload = snapshotToPayload(await h.store.readSnapshot());
	const rows = rowsOf("uid1", payload);
	expect(rows.sales).toHaveLength(3);
	expect(rows.sales.every((r) => r.tax > 0 && r.serviceCharge > 0)).toBe(true);
	expect(rows.sales.some((r) => r.discount > 0)).toBe(true);
	for (const s of payload.sales) {
		const row = rows.sales.find((r) => r.sourceId === s.id), f = saleFigures(s);
		expect(row.itemsTotal - row.discount + row.serviceCharge + row.tax).toBeCloseTo(row.originalTotal, 2);
		expect([row.itemsTotal, row.discount, row.serviceCharge]).toEqual([f.item, f.disc, f.tips].map((n) => expect.closeTo(n, 2)));
		expect(rows.sale_items.filter((i) => i.receipt === s.receipt).reduce((a, i) => a + i.lineTotal, 0)).toBeCloseTo(row.itemsTotal, 2);
		expect(row.staff).toBe("Owner");
	}
	expect(rows.sales.find((r) => r.sourceId === refunded.id)).toMatchObject({ status: "refunded", total: 0, refunded: refunded.total, reason: "Wrong item" });
	expect(rows.cash_shifts).toHaveLength(1);
	expect(rows.staff_hours).toHaveLength(1);
});
