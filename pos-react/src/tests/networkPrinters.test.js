import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../services/printing/printService", async (orig) => ({ ...(await orig()), sendToPrinter: vi.fn(async () => {}) }));
import { sendToPrinter } from "../services/printing/printService";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { KITCHEN_CONNECTIONS, RECEIPT_CONNECTIONS, connectionLabel, copyPrinters, networkError, normalizePrinter, printerError, receiptPlan, receiptPrinterId, receiptSetupHint, ticketPlan } from "../domain/devices";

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
		expect(connectionLabel(p)).toBe("Xprinter Wireless 10.0.0.7:9100");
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
	beforeEach(() => sendToPrinter.mockClear());
	const setup = () =>
		createHarness({
			settings: { businessType: "restaurant", autoPrint: true, kitchenStations: [{ id: "st-k", name: "Kitchen", type: "printer" }], devicePrinters: [receipt(net()), kitchen(net("wifi", { host: "10.0.0.8" }))] },
		});
	it("sends the receipt, once per copy, and the kitchen ticket to their addresses", async () => {
		const h = await setup();
		const p = await addProduct(h);
		const { sale } = await h.svc.sales.completeSale({ cart: [line(p)], discount: noDiscount, payment: "Card", orderChannel: "Takeaway" });
		await h.svc.sales.printCompletedSale(sale);
		sendToPrinter.mockClear();
		expect(await h.svc.printing.printReceipt(sale)).toBe(true);
		expect(sendToPrinter).toHaveBeenCalledTimes(2);
		const [printer, bytes] = sendToPrinter.mock.calls[0];
		expect(printer).toMatchObject({ host: "192.168.1.50", port: 9100 });
		expect(new TextDecoder().decode(bytes)).toContain(sale.receipt);
		sendToPrinter.mockClear();
		await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Takeaway" });
		expect(sendToPrinter.mock.calls[0][0]).toMatchObject({ host: "10.0.0.8" });
		expect(h.data().kitchenTickets.at(-1).status).toBe("printed");
	});
	it("says why when the printer cannot be reached, and keeps the ticket", async () => {
		const h = await setup();
		const p = await addProduct(h);
		sendToPrinter.mockRejectedValue(new Error("The printer at 10.0.0.8:9100 could not be reached."));
		await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Takeaway" });
		expect(h.data().kitchenTickets.at(-1).status).toBe("printer-unavailable");
		expect(await h.svc.printing.printReceipt({ receipt: "ORD-0001", lines: [], total: 0 })).toBe(false);
		expect(h.lastAlert()).toMatch(/Receipt was not printed.*could not be reached/);
		sendToPrinter.mockResolvedValue();
	});
});

describe("a network printer set on another device", () => {
	const settings = {
		printerType: "usb-direct",
		posDevices: [{ id: "other", name: "Register 1" }, { id: "dev1", name: "Register 2" }],
		devicePrinters: [{ id: "rcpt-other", deviceId: "other", role: "receipt", connection: { kind: "ethernet", host: "192.168.1.17", port: 9100 } }],
	};
	it("says which device is printing and where the network printer is set", async () => {
		const h = await createHarness({ settings });
		expect(await h.svc.printing.printReceipt({ receipt: "ORD-0001", lines: [], total: 0 })).toBe(false);
		expect(h.lastAlert()).toMatch(/USB printer is not connected[\s\S]*This device \(Register 2\)[\s\S]*set on Register 1 only[\s\S]*choose Register 2/);
	});
	it("adds nothing once the device has its own setup", () => {
		expect(receiptSetupHint(settings, "other")).toBe("");
		expect(receiptSetupHint({ ...settings, devicePrinters: [] }, "dev1")).not.toMatch(/set on/);
	});
});

describe("talking to the print service", () => {
	const settings = { url: "http://192.168.1.10:9321/", key: " k3y " };
	const printer = { kind: "wifi", host: "10.0.0.8", port: 9100 };
	const real = async () => vi.importActual("../services/printing/printService");
	afterEach(() => vi.unstubAllGlobals());

	it("posts the job with the key to the service", async () => {
		const { sendToPrinter: send } = await real();
		const fetch = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true }) }));
		vi.stubGlobal("fetch", fetch);
		await send(printer, new Uint8Array([27, 64, 65]), settings);
		const [url, init] = fetch.mock.calls[0];
		expect(url).toBe("http://192.168.1.10:9321/print");
		expect(init.headers["X-Print-Key"]).toBe("k3y");
		expect(JSON.parse(init.body)).toEqual({ host: "10.0.0.8", port: 9100, data: Buffer.from([27, 64, 65]).toString("base64") });
	});
	it("explains a missing key, an unreachable service and the service's own message", async () => {
		const { sendToPrinter: send } = await real();
		await expect(send(printer, new Uint8Array([1]), { url: settings.url, key: "" })).rejects.toThrow(/Set up the print service/);
		vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
		await expect(send(printer, new Uint8Array([1]), settings)).rejects.toThrow(/could not be reached/);
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 502, json: async () => ({ ok: false, error: "The printer at 10.0.0.8:9100 could not be reached." }) })));
		await expect(send(printer, new Uint8Array([1]), settings)).rejects.toThrow(/10\.0\.0\.8:9100/);
	});
	it("never sends the key outside this computer or the shop network", async () => {
		const { sendToPrinter: send, serviceUrlError } = await real();
		for (const url of ["http://127.0.0.1:9321", "http://localhost:9321", "http://192.168.1.10:9321", "http://10.1.2.3:9000", "http://172.20.0.4:9321", "http://shop-pc.local:9321"]) expect(serviceUrlError(url)).toBe("");
		const fetch = vi.fn();
		vi.stubGlobal("fetch", fetch);
		for (const url of ["http://example.com:9321", "http://8.8.8.8:9321", "https://192.168.1.10:9321", "http://192.168.1.10", "http://192.168.1.10:9321/x", ""]) {
			expect(serviceUrlError(url)).not.toBe("");
			await expect(send(printer, new Uint8Array([1]), { url, key: "k" })).rejects.toThrow();
		}
		expect(fetch).not.toHaveBeenCalled();
	});
});
