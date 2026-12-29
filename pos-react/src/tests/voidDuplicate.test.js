/** Issue #273: voiding one of two sales with the same receipt number must leave the other one, on every device and in the cloud. */
import { createRequire } from "node:module";
import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { mergePayload, payloadCovers } from "../services/sync/merge";
import { snapshotToPayload } from "../services/sync/payload";
import { nextOrderNumber } from "../domain/orders";

// the server's own merge, taken out of the function (it is not exported)
const src = readFileSync(createRequire(import.meta.url).resolve("../../../netlify/functions/appwrite-docs.js"), "utf8");
const serverMerge = new Function(src.slice(src.indexOf("function itemTime"), src.indexOf("// The admin portal controls")) + src.slice(src.indexOf("function mergePosPayload"), src.indexOf("// Logs which client-supplied")) + "return mergePosPayload;")();

describe("voiding a duplicate sale", () => {
	let h, real, twin, cloud;
	const payload = async () => snapshotToPayload(await h.store.readSnapshot());
	beforeEach(async () => {
		h = await createHarness();
		const tea = await addProduct(h);
		real = (await h.svc.sales.completeSale({ cart: [line(tea, 1)], discount: noDiscount, payment: "Card" })).sale;
		twin = { ...real, id: real.id + "9" };
		await h.store.write((tx) => tx.putSale(twin));
		cloud = await payload();
	});
	const everywhere = async () => {
		const local = await payload();
		const stored = serverMerge(cloud, mergePayload(cloud, local, true));
		const other = mergePayload(stored, cloud, false); // another device that still had both sales
		for (const p of [local, stored, other]) expect(payloadCovers(p, local)).toBe(true);
		return [local, stored, other].map((p) => p.sales.map((s) => s.id));
	};

	it("removes only the voided one", async () => {
		await h.svc.sales.reverseSale({ saleId: twin.id, type: "void", reason: "duplicate" });
		expect(await everywhere()).toEqual([[real.id], [real.id], [real.id]]);
		expect((await payload()).deletedIds.saleReceipts).not.toContain(real.receipt); // a device on the old version keeps the real sale too
	});
	it("permanently deleting a refunded duplicate removes only that one", async () => {
		await h.svc.sales.reverseSale({ saleId: twin.id, type: "refund", reason: "duplicate" });
		await h.svc.sales.deleteSalePermanently(twin.id, true);
		expect(await everywhere()).toEqual([[real.id], [real.id], [real.id]]);
	});
	it("voiding both removes both, they stay gone, and their number is not used again", async () => {
		await h.svc.sales.reverseSale({ saleId: twin.id, type: "void", reason: "duplicate" });
		await h.svc.sales.reverseSale({ saleId: real.id, type: "void", reason: "mistake" });
		expect(await everywhere()).toEqual([[], [], []]);
		expect((await payload()).deletedIds.saleReceipts).toContain(real.receipt);
		expect(nextOrderNumber(h.data(), "dev1").number).not.toBe(real.receipt);
	});
	it("a new sale that gets the number of a deleted one survives the sync", () => {
		const deleted = { ...cloud, sales: [], deletedIds: { ...cloud.deletedIds, sales: ["old"], saleReceipts: [real.receipt] } };
		const local = { ...deleted, sales: [real] };
		expect(serverMerge(deleted, mergePayload(deleted, local, true)).sales).toHaveLength(1);
		expect(payloadCovers(deleted, local)).toBe(false); // not uploaded yet, so it stays pending
	});
});
