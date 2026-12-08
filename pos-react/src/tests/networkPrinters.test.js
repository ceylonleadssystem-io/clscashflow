import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("../printers/xprinter/networkPrinter", async (orig) => ({ ...(await orig()), sendToPrinter: vi.fn(async () => {}) }));
import { sendToPrinter } from "../printers/xprinter/networkPrinter";
vi.mock("../printers/xprinter/helperClient", () => ({ helperRunning: vi.fn(async () => false), sendViaHelper: vi.fn(async () => {}) }));
import { helperRunning, sendViaHelper } from "../printers/xprinter/helperClient";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { KOT_RETRY } from "../services/pos/printing";
KOT_RETRY.waitMs = 0; // the tries still happen, without the wait
import { PRINTER_MODELS } from "../printers";
import { KITCHEN_CONNECTIONS, RECEIPT_CONNECTIONS, connectionLabel, copyPrinters, labelConnection, labelTarget, networkError, normalizePrinter, printerError, receiptPlan, receiptPrinterId, receiptSetupHint, ticketPlan } from "../domain/devices";
import { labelPrinter } from "../services/printing/labelPrinter";

const net = (kind = "ethernet", extra = {}) => ({ kind, host: "192.168.1.50", ...extra });
const receipt = (connection) => ({ id: receiptPrinterId("dev1"), deviceId: "dev1", role: "receipt", connection, receiptCopies: 2 });
const kitchen = (connection) => ({ id: "k1", deviceId: "dev1", role: "kitchen", stationId: "st-k", connection });

describe("network printer settings", () => {
	it("offers USB, Wi-Fi and Ethernet for receipt and kitchen printers", () => {
		for (const list of [RECEIPT_CONNECTIONS, KITCHEN_CONNECTIONS]) expect(list.map((c) => c.value)).toEqual(expect.arrayContaining(["system", "usb", "wifi", "ethernet"]));
	});
	it("only takes an address on the shop network", () => {
		for (const host of ["192.168.1.50", "10.0.0.7", "172.20.1.4", "169.254.3.3", "kitchen-1.local"]) expect(networkError({ host })).toBe("");
		for (const host of ["", "192.168.1", "300.1.1.1", "8.8.8.8", "172.32.0.1", "127.0.0.1", "example.com", "192.168.1.50/x", "http://192.168.1.50", "192.168.1.50:80", "a b"]) expect(networkError({ host })).toMatch(/IP address/);
	});
	it("stores just the address, and refuses to save a wrong one", () => {
		const p = normalizePrinter(receipt({ kind: "wifi", host: " 10.0.0.7 ", port: 9100 }));
		expect(p.connection).toEqual({ kind: "wifi", host: "10.0.0.7" });
		expect(connectionLabel(p)).toBe("Xprinter Wireless 10.0.0.7");
		expect(printerError(p)).toBe("");
		expect(printerError(normalizePrinter(receipt({ kind: "wifi", host: "nope.." })))).toMatch(/IP address/);
	});
	it("passes the address to the print plans and keeps it when the setup is copied", () => {
		const settings = { devicePrinters: [receipt(net()), kitchen(net("wifi", { host: "10.0.0.8" }))] };
		expect(receiptPlan(settings, "dev1")).toMatchObject({ kind: "ethernet", host: "192.168.1.50", copies: 2 });
		expect(ticketPlan(settings, "dev1", { id: "st-k", name: "Kitchen" }).primary.printer).toEqual({ kind: "wifi", host: "10.0.0.8" });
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
		expect(printer).toMatchObject({ host: "192.168.1.50" });
		expect(new TextDecoder().decode(bytes)).toContain(sale.receipt);
		sendToPrinter.mockClear();
		await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Takeaway" });
		expect(sendToPrinter.mock.calls[0][0]).toMatchObject({ host: "10.0.0.8" });
		expect(h.data().kitchenTickets.at(-1).status).toBe("printed");
	});
	it("leaves the logo and QR pictures off a network receipt", async () => {
		const h = await createHarness({ settings: { logo: "data:image/png;base64,AAAA", receiptSocialQr: "data:image/png;base64,AAAA", devicePrinters: [receipt(net())] } });
		await h.svc.printing.printReceipt({ receipt: "ORD-0001", lines: [{ name: "Tea", price: 100, qty: 1 }], total: 100 });
		const bytes = [...sendToPrinter.mock.calls[0][1]];
		expect(bytes.some((b, i) => b === 29 && bytes[i + 1] === 118 && bytes[i + 2] === 48)).toBe(false); // no GS v 0 picture
		expect(bytes.length).toBeLessThan(900);
	});
	it("asks the printer for its stored logo when that is switched on, and only then", async () => {
		const stored = [27, 64, 27, 97, 1, 28, 112, 1, 0];
		const print = async (connection) => {
			sendToPrinter.mockClear();
			const h = await createHarness({ settings: { logo: "data:image/png;base64,AAAA", devicePrinters: [receipt(connection)] } });
			await h.svc.printing.printReceipt({ receipt: "ORD-0001", lines: [{ name: "Tea", price: 100, qty: 1 }], total: 100 });
			return [...sendToPrinter.mock.calls[0][1]];
		};
		expect((await print(net("ethernet", { storedLogo: true }))).slice(0, stored.length)).toEqual(stored);
		const off = await print(net());
		expect(off.some((b, i) => b === 28 && off[i + 1] === 112)).toBe(false);
		expect(normalizePrinter(receipt(net("wifi", { storedLogo: true }))).connection).toEqual({ kind: "wifi", host: "192.168.1.50", storedLogo: true });
	});
	it("says why when the printer cannot be reached, and keeps the ticket", async () => {
		const h = await setup();
		const p = await addProduct(h);
		sendToPrinter.mockRejectedValue(new Error("The printer at 10.0.0.8:9100 could not be reached."));
		sendToPrinter.mockClear();
		await h.svc.sales.saveOpenOrder({ cart: [line(p)], discount: noDiscount, sendKitchen: true, orderChannel: "Takeaway" });
		// 5 tries on the kitchen printer, then 1 on the receipt printer (also unreachable here): the ticket waits in the Order Queue
		expect(sendToPrinter).toHaveBeenCalledTimes(KOT_RETRY.tries + 1);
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

describe("printing through the printer's web page", () => {
	const real = () => vi.importActual("../printers/xprinter/networkPrinter");
	const job = Uint8Array.from({ length: 701 }, (_, i) => i % 256);
	const bytesOf = (url) => new URL(url).searchParams.get("content").split(" ").map((h) => parseInt(h, 16));
	afterEach(() => vi.unstubAllGlobals());

	it("sends the whole job in order, in parts the form accepts", async () => {
		const { printUrls, PART_BYTES } = await real();
		const urls = printUrls("192.168.1.17", job);
		expect(urls).toHaveLength(Math.ceil(job.length / PART_BYTES));
		for (const url of urls) {
			const q = new URL(url);
			expect(q.origin + q.pathname).toBe("http://192.168.1.17/prt_test.htm");
			expect(q.searchParams.get("hex_mode")).toBe("on");
			expect(q.searchParams.get("Send")).toBe(" Print Test ");
			expect(q.searchParams.get("content").length).toBeLessThanOrEqual(1024);
		}
		expect(urls.flatMap(bytesOf)).toEqual([...job]);
	});
	it("asks without reading the answer, one part at a time, and one job at a time per printer", async () => {
		const { sendToPrinter: send } = await real();
		const seen = [];
		let open = 0;
		vi.stubGlobal("fetch", vi.fn(async (url, init) => {
			expect(++open).toBe(1);
			expect(init).toMatchObject({ mode: "no-cors", cache: "no-store", targetAddressSpace: "local" });
			await new Promise((r) => setTimeout(r, 1));
			seen.push(...bytesOf(url));
			open -= 1;
		}));
		const second = Uint8Array.from({ length: 400 }, () => 7);
		await Promise.all([send({ host: "192.168.1.17" }, job), send({ host: "192.168.1.17" }, second)]);
		expect(seen).toEqual([...job, ...second]);
	});
	it("says when the printer cannot be reached or stops part way, and carries on with the next job", async () => {
		const { sendToPrinter: send } = await real();
		const fetch = vi.fn(async () => Promise.reject(new TypeError("Failed to fetch")));
		vi.stubGlobal("fetch", fetch);
		await expect(send({ host: "192.168.1.9" }, job)).rejects.toThrow(/could not be reached[\s\S]*Allow/);
		expect(fetch).toHaveBeenCalledTimes(1);
		fetch.mockResolvedValueOnce({}).mockRejectedValueOnce(new TypeError("Failed to fetch"));
		await expect(send({ host: "192.168.1.9" }, job)).rejects.toThrow(/part way/);
		fetch.mockResolvedValue({});
		await expect(send({ host: "192.168.1.9" }, job)).resolves.toBeUndefined();
	});
});

describe("printing through the Ceylonry Print Helper", () => {
	const sale = { receipt: "ORD-0001", lines: [{ name: "Tea", price: 100, qty: 1 }], total: 100 };
	const print = async (running) => {
		[sendToPrinter, helperRunning, sendViaHelper].forEach((m) => m.mockClear());
		helperRunning.mockResolvedValue(running);
		const h = await createHarness({ settings: { devicePrinters: [receipt(net())] } });
		return h.svc.printing.printReceipt(sale);
	};
	it("uses the helper when it is running, otherwise the browser path", async () => {
		await print(true);
		expect(sendViaHelper).toHaveBeenCalledTimes(2);
		expect(sendViaHelper.mock.calls[0][0]).toMatchObject({ host: "192.168.1.50" });
		expect(sendToPrinter).not.toHaveBeenCalled();
		await print(false);
		expect(sendViaHelper).not.toHaveBeenCalled();
		expect(sendToPrinter).toHaveBeenCalledTimes(2);
	});
	it("reports a helper that fails, and no longer keeps a per-printer helper choice", async () => {
		sendViaHelper.mockRejectedValueOnce(new Error("The printer at 192.168.1.50 could not be reached."));
		expect(await print(true)).toBe(false);
		expect(normalizePrinter(receipt(net("wifi", { helper: "off" }))).connection).toEqual({ kind: "wifi", host: "192.168.1.50" });
	});
});

describe("printer model", () => {
	it("is saved on the printer; a missing or unknown model is Xprinter, the only one offered for now", () => {
		expect(PRINTER_MODELS.map((m) => m.id)).toEqual(["xprinter"]);
		expect(normalizePrinter(receipt(net())).model).toBe("xprinter");
		expect(normalizePrinter({ ...receipt(net()), model: "acme" }).model).toBe("xprinter");
		expect(normalizePrinter({ ...kitchen(net()), model: "xprinter" }).model).toBe("xprinter");
	});
});

describe("kitchen tickets and labels through the print helper", () => {
	const label = { labelPrinters: { dev1: { kind: "wifi", host: "10.0.0.9" } }, barcodePrinter: { vendorId: 1 } };
	beforeEach(() => {
		sendToPrinter.mockClear();
		sendViaHelper.mockClear();
		helperRunning.mockResolvedValue(false);
	});
	afterEach(() => helperRunning.mockResolvedValue(false));

	it("sends a kitchen ticket to the helper when it is running, else to the printer's page", async () => {
		const station = { id: "st-k", name: "Kitchen", type: "printer", printer: net() };
		const h = await createHarness({ settings: { businessType: "restaurant" } });
		await h.svc.printing.testStation(station);
		expect(sendToPrinter).toHaveBeenCalledTimes(1);
		helperRunning.mockResolvedValue(true);
		await h.svc.printing.testStation(station);
		expect(sendViaHelper).toHaveBeenCalledTimes(1);
		expect(sendToPrinter).toHaveBeenCalledTimes(1);
	});
	it("keeps a device on USB labels unless a usable network address is saved for it", () => {
		expect(labelTarget(label, "dev1")).toEqual({ vendorId: 1, network: { host: "10.0.0.9" } });
		expect(labelTarget(label, "dev2")).toEqual({ vendorId: 1 });
		expect(labelConnection({ labelPrinters: { dev1: { kind: "wifi", host: "8.8.8.8" } } }, "dev1")).toEqual({ kind: "usb", model: "xprinter" });
	});
	it("prints a network label job only through the helper", async () => {
		await expect(labelPrinter.calibrate(labelTarget(label, "dev1"))).rejects.toThrow(/Print Helper/);
		helperRunning.mockResolvedValue(true);
		await labelPrinter.calibrate(labelTarget(label, "dev1"));
		expect(sendViaHelper).toHaveBeenCalledWith({ host: "10.0.0.9" }, expect.any(Uint8Array));
		expect(new TextDecoder().decode(sendViaHelper.mock.calls[0][1])).toContain("GAPDETECT");
	});
});

describe("invoice for an unpaid order", () => {
	it("prints the receipt layout without payment lines, and no sale is saved", async () => {
		sendToPrinter.mockClear();
		const h = await createHarness({ settings: { businessType: "retail", devicePrinters: [{ ...receipt(net()), receiptCopies: 1 }] } });
		const p = await addProduct(h);
		const sales = h.data().sales.length;
		const { receiptLayout } = await import("../services/printing/documents");
		const base = { receipt: "ORD-0001", date: "2026-12-06", lines: [{ name: "Tea", qty: 2, price: 100 }], total: 200, payment: "Cash", cashTendered: 500, changeGiven: 300 };
		const text = (sale) => receiptLayout(sale, {}).main.map((l) => l.text).join("\n");
		expect(text(base)).toMatch(/Paid by Cash/);
		const invoice = text({ ...base, invoice: true, customerName: "Acme" });
		expect(invoice).toMatch(/INVOICE ORD-0001/);
		expect(invoice).toMatch(/Customer: Acme/);
		expect(invoice).toMatch(/Payment due/);
		expect(invoice).not.toMatch(/Paid by|Cash received|Change/);
		await h.svc.sales.printInvoice({ cart: [line(p)], discount: noDiscount });
		expect(sendToPrinter).toHaveBeenCalledTimes(1);
		const sent = new TextDecoder("latin1").decode(sendToPrinter.mock.calls[0][1]);
		expect(sent).toMatch(/INVOICE/);
		expect(sent).not.toMatch(/Paid by/);
		expect(h.data().sales.length).toBe(sales);
	});
});
