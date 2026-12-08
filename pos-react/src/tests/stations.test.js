import { describe, it, expect, beforeEach, vi } from "vitest";
vi.mock("../services/printing/printDocument", async (orig) => ({ ...(await orig()), printHtmlInFrame: vi.fn() })); // no browser here: the print dialog is not opened
import { kdsLink } from "../KDS/link";
import { kitchenStations, stationPrinter } from "../domain/kitchenStations";
import { kotEscPos } from "../services/printing/documents";

describe("several Kitchen Displays", () => {
	beforeEach(() => {
		["pos.kds.pairs", "pos.kds.pairId", "pos.kds.outbox", "pos.kds.outbox.a", "pos.kds.outbox.b"].forEach((k) => localStorage.removeItem(k));
		kdsLink.sync([]);
	});
	it("gives the pairing made before stations to the first Kitchen Display station only", () => {
		localStorage.setItem("pos.kds.pairId", "old-pair");
		localStorage.setItem("pos.kds.outbox", JSON.stringify([{ at: Date.now(), ticket: { id: "t0" } }]));
		kdsLink.sync(["a", "b"]);
		expect(kdsLink.station("a").state().paired).toBe(true);
		expect(kdsLink.station("b").state().paired).toBe(false);
		expect(kdsLink.station("a").pending()).toBe(1);
		expect(localStorage.getItem("pos.kds.pairId")).toBeNull();
		expect(kdsLink.state()).toMatchObject({ paired: true, connected: false, pairedCount: 1 });
	});
	it("keeps each station's tickets in its own outbox", () => {
		kdsLink.sync(["a", "b"]);
		kdsLink.send({ id: "t1" }, "a");
		kdsLink.send({ id: "t2" }, "b");
		kdsLink.send({ id: "t3" }, "b");
		expect([kdsLink.station("a").pending(), kdsLink.station("b").pending()]).toEqual([1, 2]);
	});
});

describe("station printers", () => {
	it("keeps a known printer kind and the chosen USB device, and drops anything else", () => {
		expect(stationPrinter({ printer: { kind: "usb", usb: { vendorId: 1046, productId: 20497, serialNumber: "X1", extra: 1 } } })).toEqual({ kind: "usb", usb: { vendorId: 1046, productId: 20497, serialNumber: "X1", productName: "USB printer" } });
		expect(stationPrinter({ printer: { kind: "fax" } })).toEqual({ kind: "none" });
		expect(kitchenStations({ kitchenStations: [{ id: "k", name: "Kds", type: "kds", printer: { kind: "system" } }] })).toEqual([{ id: "k", name: "Kds", type: "kds" }]);
	});
	it("prints a kitchen ticket as ESC/POS text with the station, items, modifiers and a cut", () => {
		const bytes = kotEscPos({ station: "Bar", orderNumber: "ORD-1", reference: "T4", lines: [{ qty: 2, name: "Mojito", modifiers: [{ groupName: "Ice", optionName: "Less" }] }, { isDiscount: true, qty: 1, name: "Disc" }] });
		const text = new TextDecoder().decode(bytes);
		expect(text).toContain("KITCHEN ORDER");
		expect(text).toContain("Bar");
		expect(text).toContain("2 x Mojito");
		expect(text).toContain("Ice: Less");
		expect(text).not.toContain("Disc");
		expect([...bytes.slice(-4)]).toEqual([29, 86, 66, 0]);
	});
});

describe("sending an order to several stations", () => {
	it("makes one ticket per station and queues each KDS ticket for its own screen", async () => {
		const { createHarness } = await import("./harness");
		["pos.kds.pairs", "pos.kds.outbox.k1", "pos.kds.outbox.k2"].forEach((k) => localStorage.removeItem(k));
		const h = await createHarness({
			features: { "checkout.kds": true },
			settings: {
				businessType: "restaurant",
				kitchenStations: [
					{ id: "k1", name: "Hot line", type: "kds" },
					{ id: "k2", name: "Cold line", type: "kds" },
					{ id: "p1", name: "Bar", type: "printer", printer: { kind: "none" } },
				],
			},
		});
		const burger = { id: "b", name: "Burger", stationIds: ["k1", "p1"] };
		const salad = { id: "s", name: "Salad", stationIds: ["k2"] };
		await h.store.write((tx) => [burger, salad].forEach((p) => tx.put("products", p)));
		await h.refresh();
		const order = { id: "o1", orderNumber: "ORD-9", lines: [{ productId: "b", name: "Burger", qty: 1 }, { productId: "s", name: "Salad", qty: 2 }, { productId: "x", name: "Water", qty: 1 }] };
		await h.svc.printing.sendToKitchen(order);
		const tickets = h.data().kitchenTickets;
		const by = (st) => tickets.find((t) => t.station === st)?.lines.map((l) => l.name);
		expect(by("Hot line")).toEqual(["Burger", "Water"]);
		expect(by("Cold line")).toEqual(["Salad"]);
		expect(by("Bar")).toEqual(["Burger"]);
		// Bar has no printer on this register, so its ticket went to the receipt printer (here the print dialog)
		expect(tickets.find((t) => t.station === "Bar")).toMatchObject({ status: "printed", printedOn: "receipt-printer" });
		expect([kdsLink.station("k1").pending(), kdsLink.station("k2").pending()]).toEqual([1, 1]);
	});
});

describe("Kitchen Display pairings shared by every register", () => {
	beforeEach(() => ["pos.kds.pairs", "pos.kds.pairId"].forEach((k) => localStorage.removeItem(k)));
	it("uses the business pairings, moves this device's old pairings into them, and follows an unpair made elsewhere", () => {
		localStorage.setItem("pos.kds.pairs", JSON.stringify({ b: "pair-b" }));
		const saved = [];
		kdsLink.share({ a: "pair-a" }, (next) => saved.push(next));
		kdsLink.sync(["a", "b"]);
		expect(saved).toEqual([{ a: "pair-a", b: "pair-b" }]);
		expect(localStorage.getItem("pos.kds.pairs")).toBeNull();
		expect([kdsLink.station("a").state().paired, kdsLink.station("b").state().paired]).toEqual([true, true]);
		kdsLink.share({ a: "pair-a" }, (next) => saved.push(next)); // b unpaired on another register
		expect(kdsLink.station("b").state().paired).toBe(false);
		kdsLink.station("a").unpair();
		expect(saved.at(-1)).toEqual({});
		kdsLink.share(null, null);
		kdsLink.sync([]);
	});
});

describe("category kitchen stations", () => {
	it("gives a new item its category's stations, else the main station", async () => {
		const { defaultStationIds, changedCategoryStations } = await import("../domain/kitchenStations");
		const settings = {
			kitchenStations: [{ id: "k", name: "Kitchen", type: "printer" }, { id: "b", name: "Bar", type: "printer" }, { id: "d", name: "Hot line", type: "kds" }],
			categorySettings: [{ id: "drinks", name: "Drinks", stationIds: ["b", "d", "gone"] }],
		};
		expect(defaultStationIds(settings, "Drinks ", true)).toEqual(["b", "d"]);
		expect(defaultStationIds(settings, "Food", true)).toEqual(["k"]);
		expect(defaultStationIds({}, "Food")).toEqual([]);
		expect(changedCategoryStations([{ id: "a", stationIds: ["k"] }, { id: "c", stationIds: ["k"] }], [{ id: "a", stationIds: ["k"] }, { id: "b", stationIds: ["b"] }])).toEqual([
			{ id: "c", stationIds: [] },
			{ id: "b", stationIds: ["b"] },
		]);
	});
	it("puts every item of the category on its stations when the menu is published", async () => {
		const { createHarness, addProduct } = await import("./harness");
		const h = await createHarness({ settings: { businessType: "restaurant", kitchenStations: [{ id: "k", name: "Kitchen", type: "printer" }, { id: "b", name: "Bar", type: "printer" }] } });
		const tea = await addProduct(h, { name: "Tea", category: "Drinks" });
		const juice = await addProduct(h, { name: "Juice", category: "Drinks", stationIds: ["k"] });
		const cake = await addProduct(h, { name: "Cake", category: "Food" });
		expect(tea.stationIds).toEqual(["k"]); // new item: the main station
		expect(await h.svc.settings.saveMenuEntity("categorySettings", { name: "Drinks", stationIds: ["b", "k"] })).toBe(true);
		expect(h.data().products.find((p) => p.id === tea.id).stationIds).toEqual(["k"]); // a draft until published
		await h.svc.settings.publishMenu();
		const st = (p) => h.data().products.find((x) => x.id === p.id).stationIds;
		expect([st(tea), st(juice), st(cake)]).toEqual([["b", "k"], ["b", "k"], ["k"]]);
		expect((await addProduct(h, { name: "Soda", category: "Drinks" })).stationIds).toEqual(["b", "k"]);
	});
});
