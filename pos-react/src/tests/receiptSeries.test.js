import { describe, expect, it } from "vitest";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { formatOrderNumber, isSequential, migrateOrderNumbers, nextSequence, orderSequenceFrom, parseOrderNumber } from "../domain/orders";
import { devicesOf, seriesError, seriesFor, withReceiptLetters } from "../domain/devices";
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

describe("default receipt letters", () => {
	const device = (id, series) => ({ id, name: "Register " + id, kind: "register", ...(series === undefined ? {} : { series }) });
	const letters = (list) => list.map((d) => d.series || "");

	it("leaves the first device plain and letters the others from B", () => {
		const four = [device("1"), device("2"), device("3"), device("4")];
		expect(letters(withReceiptLetters(four))).toEqual(["", "B", "C", "D"]);
		expect(letters(withReceiptLetters(four))).toEqual(letters(withReceiptLetters(four))); // two devices working it out agree
	});
	it("keeps letters the owner chose and fills the gaps", () => {
		expect(letters(withReceiptLetters([device("1", "B"), device("2"), device("3"), device("4", "D")]))).toEqual(["B", "", "C", "D"]);
		expect(letters(withReceiptLetters([device("1", "C"), device("2", "C"), device("3", "C")]))).toEqual(["C", "", "B"]);
	});
	it("changes nothing when every device is already apart", () => {
		for (const list of [[], [device("1")], [device("1"), device("2", "B")], [device("1", "X"), device("2", "Y")]]) expect(withReceiptLetters(list)).toBe(list);
	});
	it("goes on to two letters after Z", () => {
		const many = withReceiptLetters(Array.from({ length: 29 }, (_, i) => device(String(i + 1))));
		expect(letters(many).slice(25)).toEqual(["Z", "AA", "AB", "AC"]);
		expect(new Set(letters(many)).size).toBe(29);
	});
	it("letters a new device as it registers, and older devices on the next look", async () => {
		const h = await createHarness({ settings: { posDevices: [device("a"), device("b")] } });
		expect(await h.svc.settings.assignDeviceLetters()).toBe(false); // waits until this device is in the list
		await h.svc.settings.registerDevice();
		expect(letters(h.data().settings.posDevices)).toEqual(["", "B", "C"]);
		expect(seriesFor(h.data().settings, "dev1")).toBe("C");
		expect(await h.svc.settings.assignDeviceLetters()).toBe(false);
		await h.svc.settings.saveDevice({ id: "b", name: "Register b", kind: "register", series: "" });
		expect(await h.svc.settings.assignDeviceLetters()).toBe(true);
		expect(letters(h.data().settings.posDevices)).toEqual(["", "B", "C"]);
	});
	it("keeps a single register on plain numbers", async () => {
		const h = await createHarness();
		await h.svc.settings.registerDevice();
		expect(seriesFor(h.data().settings, "dev1")).toBe("");
	});
});
