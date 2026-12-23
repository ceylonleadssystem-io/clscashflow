/**
 * Issue #265: a table that was paid must stay paid and be charged once, whatever the sync loop, a second device or a repeated tap does.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { CloudSyncService } from "../services/cloud.service";
import { mergeList, mergePayload, payloadCovers } from "../services/sync/merge";
import { T } from "../db/tables";

const AT = (s) => new Date(Date.UTC(2026, 0, 1, 12, 0, s)).toISOString();

describe("paying a table once", () => {
	let h, tea, order;
	const save = (o = {}) => h.svc.sales.saveOpenOrder({ cart: [line(tea, 2)], discount: noDiscount, reference: "Table 4", orderChannel: "Dine-in", ...o });
	const pay = (id) => h.svc.sales.completeSale({ cart: [line(tea, 2)], discount: noDiscount, payment: "Card", openOrderId: id });
	beforeEach(async () => {
		h = await createHarness();
		tea = await addProduct(h);
		order = await save();
	});

	it("refuses a second payment for a check that is already paid", async () => {
		expect((await pay(order.id)).sale).toBeTruthy();
		expect(await pay(order.id)).toBeNull();
		expect(h.lastAlert()).toMatch(/already (been )?(paid|closed)/);
		expect(h.data().sales).toHaveLength(1);
	});
	it("records one sale when two payments for the same check are submitted together", async () => {
		const results = await Promise.all([pay(order.id), pay(order.id)]);
		expect(results.filter((r) => r?.sale)).toHaveLength(1);
		await h.refresh();
		expect(h.data().sales).toHaveLength(1);
	});
	it("does not reopen a paid table when an old copy of its check is saved", async () => {
		await pay(order.id);
		expect(await save({ openOrderId: order.id })).toBeFalsy();
		expect(h.data().openOrders).toMatchObject([{ id: order.id, status: "paid" }]);
	});
	it("asks before charging a check that still shows open although a sale was recorded for it", async () => {
		await pay(order.id);
		await h.store.write((tx) => tx.put(T.openOrders, { ...h.data().openOrders[0], status: "open" }));
		h.answers.confirm = false;
		expect(await pay(order.id)).toBeNull();
		expect(h.data().sales).toHaveLength(1);
		h.answers.confirm = true;
		expect((await pay(order.id)).sale).toBeTruthy();
	});
});

describe("sync never undoes a payment", () => {
	it("keeps a sale and its paid table when they are saved while cloud changes are being applied", async () => {
		const h = await createHarness();
		const tea = await addProduct(h);
		const order = await h.svc.sales.saveOpenOrder({ cart: [line(tea, 2)], discount: noDiscount, reference: "Table 4", orderChannel: "Dine-in" });
		const sync = new CloudSyncService({ clsBackend: {}, onStatus: () => {} });
		const user = { uid: "uid1", email: "owner@test.lk" };
		sync.store = h.store;
		sync.ctx = { profile: { name: "Owner", posBusinessName: "Test Cafe" }, workspaceUser: user };
		sync.syncNow = async () => {};
		// another device added a customer; the table is paid here right after sync has read the local data
		const remote = JSON.parse(JSON.stringify(await sync._localPayload()));
		remote.customers = [{ id: "c9", name: "Nimal", updatedAt: AT(1) }];
		const real = h.store.replaceAll.bind(h.store);
		let paid = false;
		h.store.replaceAll = async (...args) => {
			if (!paid) {
				paid = true;
				await h.svc.sales.completeSale({ cart: [line(tea, 2)], discount: noDiscount, payment: "Card", openOrderId: order.id });
			}
			return real(...args);
		};
		await sync._applyRemote(remote, "s1");
		await h.refresh();
		expect(h.data().sales).toHaveLength(1);
		expect(h.data().openOrders[0].status).toBe("paid");
		expect(h.data().customers.some((c) => c.id === "c9")).toBe(true); // and the other device's change arrived too
	});
	it("a closed check wins over an older device's later edit, on either side, and the push is confirmed", () => {
		const paid = { id: "o1", status: "paid", saleId: "s", updatedAt: AT(1) };
		const open = { id: "o1", status: "open", updatedAt: AT(5) };
		for (const [remote, local] of [[paid, open], [open, paid]]) {
			const merged = mergePayload({ openOrders: [remote] }, { openOrders: [local] }, true);
			expect(merged.openOrders).toMatchObject([{ id: "o1", status: "paid", saleId: "s" }]);
			expect(payloadCovers(merged, { openOrders: [local] })).toBe(true);
		}
		expect(mergeList([{ ...open, updatedAt: AT(1) }], [{ ...open, note: "x" }])[0].note).toBe("x"); // two open copies: the newer one, as before
	});
});
