import { describe, expect, it } from "vitest";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { formatOrderNumber, isSequential, migrateOrderNumbers, nextSequence, orderSequenceFrom, parseOrderNumber } from "../domain/orders";
import { devicesOf, seriesError, seriesFor } from "../domain/devices";
import { mergePayload } from "../services/sync/merge";

const sale = (receipt) => ({ id: receipt, receipt, orderNumber: receipt });
const devices = [{ id: "dev1", name: "Front", kind: "register" }, { id: "dev2", name: "Bar", kind: "register", series: "B" }];

describe("receipt numbers per register", () => {
	it("formats and reads plain and lettered numbers", () => {
		expect(formatOrderNumber(7)).toBe("ORD-0007");
		expect(formatOrderNumber(125, "B")).toBe("ORD-B-0125");
		expect(parseOrderNumber("ORD-AB-0012")).toEqual({ series: "AB", n: 12 });
		expect(parseOrderNumber("INV-0001")).toBeNull();
		expect(orderSequenceFrom("ORD-B-0125")).toBe(0);
		expect(orderSequenceFrom("ORD-B-0125", "B")).toBe(125);
		expect(isSequential("ORD-B-0125")).toBe(true);
		expect(isSequential("483920")).toBe(false);
	});
	it("starts a lettered series from the highest number in use, then counts on its own", () => {
		const plain = [sale("ORD-0123"), sale("ORD-0124")];
		expect(nextSequence({}, plain, [], "B")).toBe(125);
		const both = [...plain, sale("ORD-B-0125"), sale("ORD-0400")];
		expect(nextSequence({}, both, [], "B")).toBe(126);
		expect(nextSequence({}, both, [], "C")).toBe(401);
		expect(nextSequence({}, both, [])).toBe(401);
		expect(nextSequence({}, [...plain, sale("ORD-B-0900")], [])).toBe(125); // another series does not move the plain one
		expect(nextSequence({ nextOrderSequence: 200 }, plain, [], "B")).toBe(200);
		expect(nextSequence({}, [], [], "B")).toBe(1);
	});
	it("never reuses the number of a deleted sale", () => {
		const meta = { deletedIds: { saleReceipts: ["ORD-B-0126", "ORD-0130"] } };
		expect(nextSequence(meta, [sale("ORD-B-0125")], [], "B")).toBe(127);
		expect(nextSequence(meta, [sale("ORD-0124")], [])).toBe(131);
	});
	it("leaves lettered numbers alone when old numbers are tidied up", () => {
		const m = migrateOrderNumbers([sale("ORD-B-0125"), sale("998877")], [], { orderSequenceVersion: 2 });
		expect(m.sales.map((s) => s.receipt)).toEqual(["ORD-B-0125", "ORD-0001"]);
		expect(m.nextOrderSequence).toBe(2);
	});
	it("takes one or two unused letters per device", () => {
		const settings = { posDevices: devices };
		expect(seriesFor(settings, "dev2")).toBe("B");
		expect(seriesFor(settings, "dev1")).toBe("");
		expect(seriesError(settings, { id: "dev1", series: "" })).toBe("");
		expect(seriesError(settings, { id: "dev1", series: "c" })).toBe("");
		expect(seriesError(settings, { id: "dev1", series: "b" })).toMatch(/Bar already uses/);
		for (const series of ["ABC", "1", "B-"]) expect(seriesError(settings, { id: "dev1", series })).toMatch(/one or two letters/);
		expect(devicesOf({ posDevices: [{ ...devices[0], series: "<x>" }] })[0].series).toBe("");
	});
	it("saves the letter from Device Manager and refuses a duplicate", async () => {
		const h = await createHarness({ settings: { posDevices: devices } });
		expect(await h.svc.settings.saveDevice({ id: "dev1", name: "Front", kind: "register", series: "b" })).toBeFalsy();
		expect(h.lastAlert()).toMatch(/already uses/);
		expect(await h.svc.settings.saveDevice({ id: "dev1", name: "Front", kind: "register", series: "c" })).toBe(true);
		expect(seriesFor(h.data().settings, "dev1")).toBe("C");
	});
	it("numbers sales and saved orders with the register's letter, leaving the plain count alone", async () => {
		const h = await createHarness({ settings: { posDevices: devices } });
		const p = await addProduct(h);
		const sell = async () => (await h.svc.sales.completeSale({ cart: [line(p)], discount: noDiscount, payment: "Card" })).sale.receipt;
		expect(await sell()).toBe("ORD-0001");
		h.session.deviceId = "dev2";
		expect(await sell()).toBe("ORD-B-0002");
		const order = await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, orderChannel: "Retail" });
		expect(order.orderNumber).toBe("ORD-B-0003");
		expect(await sell()).toBe("ORD-B-0004");
		h.session.deviceId = "dev1";
		expect(await sell()).toBe("ORD-0002");
		expect(h.data().meta.nextOrderSequence).toBe(3);
	});
	it("does not hand out the number of a permanently deleted sale again", async () => {
		const h = await createHarness({ settings: { posDevices: devices } });
		h.session.deviceId = "dev2";
		const p = await addProduct(h);
		const sell = async () => (await h.svc.sales.completeSale({ cart: [line(p)], discount: noDiscount, payment: "Card" })).sale;
		await sell();
		const second = await sell();
		await h.svc.sales.reverseSale({ saleId: second.id, type: "void", reason: "test", refundType: "full", choices: {} });
		expect(h.data().sales.map((x) => x.receipt)).not.toContain(second.receipt); // the owner's void removed it
		expect((await sell()).receipt).toBe("ORD-B-0003");
	});
	it("deleting one register's sale keeps the other register's sale", async () => {
		const sell = async (deviceId) => {
			const h = await createHarness({ settings: { posDevices: devices } });
			h.session.deviceId = deviceId;
			const p = await addProduct(h);
			return (await h.svc.sales.completeSale({ cart: [line(p)], discount: noDiscount, payment: "Card" })).sale;
		};
		const [a, b] = [await sell("dev1"), await sell("dev2")];
		expect(a.receipt).not.toBe(b.receipt);
		const empty = { settings: {}, categories: [] };
		const after = mergePayload({ ...empty, sales: [], deletedIds: { sales: [a.id], saleReceipts: [a.receipt] } }, { ...empty, sales: [b], deletedIds: {} });
		expect(after.sales.map((s) => s.receipt)).toEqual([b.receipt]);
	});
});
