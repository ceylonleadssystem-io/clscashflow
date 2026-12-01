import { beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../services/printing/printBridge", async (orig) => ({ ...(await orig()), sendRaw: vi.fn(async () => {}) }));
import { sendRaw } from "../services/printing/printBridge";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { KITCHEN_CONNECTIONS, RECEIPT_CONNECTIONS, connectionLabel, copyPrinters, networkError, normalizePrinter, printerError, receiptPlan, receiptPrinterId, ticketPlan } from "../domain/devices";

const net = (kind = "ethernet", extra = {}) => ({ kind, host: "192.168.1.50", port: 9100, ...extra });
const receipt = (connection) => ({ id: receiptPrinterId("dev1"), deviceId: "dev1", role: "receipt", connection, receiptCopies: 2 });
const kitchen = (connection) => ({ id: "k1", deviceId: "dev1", role: "kitchen", stationId: "st-k", connection });

describe("network printer settings", () => {
	it("offers USB, Wi-Fi and Ethernet for receipt and kitchen printers", () => {
		for (const list of [RECEIPT_CONNECTIONS, KITCHEN_CONNECTIONS]) expect(list.map((c) => c.value)).toEqual(expect.arrayContaining(["system", "usb", "wifi", "ethernet"]));
	});
	it("checks the address and the port", () => {
		for (const host of ["192.168.1.50", "10.0.0.7", "printer.local", "kitchen-1"]) expect(networkError({ host, port: 9100 })).toBe("");
		for (const host of ["", "192.168.1", "300.1.1.1", "http://192.168.1.50", "a b", "-x"]) expect(networkError({ host, port: 9100 })).toMatch(/IP address/);
		for (const port of [0, 70000, 1.5, "abc"]) expect(networkError({ host: "10.0.0.7", port })).toMatch(/port/);
		expect(networkError({ host: "10.0.0.7" })).toBe("");
	});
	it("stores the address with port 9100 by default, and refuses to save a wrong one", () => {
		const p = normalizePrinter(receipt({ kind: "wifi", host: " 10.0.0.7 " }));
		expect(p.connection).toEqual({ kind: "wifi", host: "10.0.0.7", port: 9100 });
		expect(connectionLabel(p)).toBe("Wi-Fi 10.0.0.7:9100");
		expect(printerError(p)).toBe("");
		expect(printerError(normalizePrinter(receipt({ kind: "wifi", host: "nope.." })))).toMatch(/IP address/);
	});
	it("passes the address to the print plans and keeps it when the setup is copied", () => {
		const settings = { devicePrinters: [receipt(net()), kitchen(net("wifi", { host: "10.0.0.8" }))] };
		expect(receiptPlan(settings, "dev1")).toMatchObject({ kind: "ethernet", host: "192.168.1.50", port: 9100, copies: 2 });
		expect(ticketPlan(settings, "dev1", { id: "st-k", name: "Kitchen" }).primary.printer).toEqual({ kind: "wifi", host: "10.0.0.8", port: 9100 });
		expect(copyPrinters(settings.devicePrinters.map(normalizePrinter), "dev2", () => "k2")[0].connection).toEqual(net());
	});
});

describe("printing to a network printer", () => {
	beforeEach(() => sendRaw.mockClear());
	const setup = () =>
		createHarness({
			settings: { businessType: "restaurant", autoPrint: true, kitchenStations: [{ id: "st-k", name: "Kitchen", type: "printer" }], devicePrinters: [receipt(net()), kitchen(net("wifi", { host: "10.0.0.8" }))] },
		});
	it("sends the receipt, once per copy, and the kitchen ticket to their addresses", async () => {
		const h = await setup();
		const p = await addProduct(h);
		const { sale } = await h.svc.sales.completeSale({ cart: [line(p)], discount: noDiscount, payment: "Card", orderChannel: "Takeaway" });
		await h.svc.sales.printCompletedSale(sale);
		sendRaw.mockClear();
		expect(await h.svc.printing.printReceipt(sale)).toBe(true);
		expect(sendRaw).toHaveBeenCalledTimes(2);
		const [printer, bytes] = sendRaw.mock.calls[0];
		expect(printer).toMatchObject({ host: "192.168.1.50", port: 9100 });
		expect(new TextDecoder().decode(bytes)).toContain(sale.receipt);
		sendRaw.mockClear();
		await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Takeaway" });
		expect(sendRaw.mock.calls[0][0]).toMatchObject({ host: "10.0.0.8" });
		expect(h.data().kitchenTickets.at(-1).status).toBe("printed");
	});
	it("says why when the printer cannot be reached, and keeps the ticket", async () => {
		const h = await setup();
		const p = await addProduct(h);
		sendRaw.mockRejectedValue(new Error("The printer at 10.0.0.8:9100 could not be reached."));
		await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Takeaway" });
		expect(h.data().kitchenTickets.at(-1).status).toBe("printer-unavailable");
		expect(await h.svc.printing.printReceipt({ receipt: "ORD-0001", lines: [], total: 0 })).toBe(false);
		expect(h.lastAlert()).toMatch(/Receipt was not printed.*could not be reached/);
		sendRaw.mockResolvedValue();
	});
});

describe("the helper and network printers", () => {
	it("opens the printer by host and port, and blames the printer when it fails", async () => {
		const { sendRaw: real } = await vi.importActual("../services/printing/printBridge");
		const create = vi.fn((target) => target);
		const qz = { websocket: { isActive: () => true }, configs: { create }, print: vi.fn(async () => {}) };
		await real({ host: "10.0.0.8", port: 9100, kind: "wifi" }, new Uint8Array([1]), async () => qz);
		expect(create).toHaveBeenCalledWith({ host: "10.0.0.8", port: 9100 });
		qz.print.mockRejectedValueOnce(new Error("Connection refused"));
		await expect(real({ host: "10.0.0.8", port: 9100 }, new Uint8Array([1]), async () => qz)).rejects.toThrow(/10\.0\.0\.8:9100 could not be reached/);
	});
});
