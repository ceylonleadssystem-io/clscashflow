/**
 * Direct 80 mm ESC/POS receipt printing over WebUSB: connect, restore a remembered printer, and send the
 * logo, receipt text, QR code and cut command in the right byte order.
 */
import { claimUsbOutput, createEmitter, transferChunks } from "./usb";
import { localPrintPreview, showPrintPreview } from "./localPrintPreview";
import { receiptHtml, receiptLayout } from "./documents";
import { sendToPrinter } from "./networkPrinter";
import { helperRunning, sendViaHelper } from "./helperClient";
import { escPosRaster } from "./imageTools";
import { createLogger } from "../../utils/logger";

const log = createLogger("printing");

const AZURE_PRINTER_VENDOR = 1046;
const AZURE_PRINTER_PRODUCT = 20497;

/**
 * Direct 80 mm ESC/POS printing over WebUSB (Android tablets in Chrome).
 * The device identity is persisted by the caller through `onRemember`.
 */
/** "Print the picture stored in the printer's memory" (FS p 1 0), centred: a few bytes instead of a picture. */
const STORED_LOGO = new Uint8Array([27, 64, 27, 97, 1, 28, 112, 1, 0, 27, 97, 0]);

/** The ESC/POS bytes of a sale's receipt (USB and network printers print the same ones). ctx.storedLogo uses the printer's own logo. */
export async function receiptBytes(sale, ctx) {
		// Byte order matters: logo raster, ESC @ (init) + the receipt lines (each with its own alignment), QR raster, then
		// "Powered by Ceylonry POS", then feed + GS V B 0 (feed + partial cut).
		const encoder = new TextEncoder();
		const { main, powered } = receiptLayout(sale, ctx);
		// left-aligned lines get one blank column on the left (the text is 46 columns of the 48), centred lines are centred
		const lines = (list) =>
			list.flatMap((l) => [27, 97, l.align === "center" ? 1 : 0, ...encoder.encode((l.align === "center" ? "" : " ") + l.text), 10]);
		const head = new Uint8Array([27, 64, ...lines(main)]);
		const tail = new Uint8Array([...lines(powered), 27, 97, 0, 10, 10, 10]);
		const cut = new Uint8Array([29, 86, 66, 0]);
		const logo = ctx.storedLogo ? STORED_LOGO : await escPosRaster(ctx.settings.logo, { size: 240, threshold: 160 });
		const qr = await escPosRaster(ctx.settings.receiptSocialQr, { size: 320, threshold: 170, leadingFeed: true, qr: true });
		const parts = [logo, head, qr, tail, cut];
		const bytes = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
		let at = 0;
		parts.forEach((p) => {
			bytes.set(p, at);
			at += p.length;
		});
	return bytes;
}

/**
 * Prints a receipt on a Wi-Fi or Ethernet printer ({ host, storedLogo, helper }). With the Ceylonry Print Helper running (helper: "auto", or
 * "on" to insist on it) the complete receipt goes through it, logo and QR code included. Otherwise no pictures are sent
 * (see networkPrinter.js). helper: "off" never uses it.
 */
export async function printNetworkReceipt(printer, sale, ctx) {
	// local test mode: no printer needed, show the receipt that would be printed
	if (localPrintPreview()) return void showPrintPreview({ title: `Receipt ${sale.receipt} (network printer ${printer.host})`, html: receiptHtml(sale, ctx) });
	const mode = printer.helper || "auto";
	if (mode === "on" || (mode === "auto" && (await helperRunning()))) return sendViaHelper(printer, await receiptBytes(sale, { ...ctx, storedLogo: false }));
	await sendToPrinter(printer, await receiptBytes(sale, { ...ctx, storedLogo: !!printer.storedLogo, settings: { ...ctx.settings, logo: "", receiptSocialQr: "" } }));
}

class ReceiptPrinter {
	constructor() {
		this.device = null;
		this.endpoint = 0;
		this.status = { message: "Checking connected hardware…", connected: false };
		this.emitter = createEmitter();
		this.onRemember = null;
		this._bind();
	}

	_bind() {
		if (typeof navigator === "undefined" || !navigator.usb) return;
		navigator.usb.addEventListener("disconnect", (e) => {
			if (this.device === e.device) {
				this.device = null;
				log.warn("USB receipt printer disconnected");
				this._set("USB printer disconnected. Reconnect the cable, then tap Connect USB Printer.", false);
			}
		});
		navigator.usb.addEventListener("connect", () => this.restore());
	}

	_set(message, connected) {
		this.status = { message, connected: !!connected };
		this.emitter.emit(this.status);
	}
	subscribe(fn) {
		fn(this.status);
		return this.emitter.subscribe(fn);
	}

	get supported() {
		return typeof navigator !== "undefined" && !!navigator.usb;
	}
	get connected() {
		return !!(this.device && this.device.opened);
	}
	/** Name of the connected USB receipt printer ("" when none). */
	get deviceName() {
		return this.connected ? this.device.productName || "USB receipt printer" : "";
	}

	async _claim(device) {
		const out = await claimUsbOutput(device, "USB receipt printer");
		this.device = device;
		this.endpoint = out.endpointNumber;
		this.onRemember?.({
			vendorId: device.vendorId,
			productId: device.productId,
			productName: device.productName || "USB receipt printer",
			serialNumber: device.serialNumber || "",
		});
		log.info("USB receipt printer connected", { device: device.productName || "USB receipt printer", vendorId: device.vendorId, productId: device.productId });
		this._set(`${device.productName || "USB receipt printer"} connected and automatic sale receipts enabled (${device.vendorId}:${device.productId}).`, true);
		return device;
	}

	async connect() {
		if (!this.supported)
			throw new Error("Direct USB printing is not available in this browser. Open Ceylonry POS in Chrome on the Android tablet, or use System Print.");
		try {
			const device = await navigator.usb.requestDevice({
				filters: [{ vendorId: AZURE_PRINTER_VENDOR, productId: AZURE_PRINTER_PRODUCT }, { classCode: 7 }],
			});
			await this._claim(device);
			return true;
		} catch (error) {
			// NotFoundError = the user closed the device picker; not a failure.
			if (error && error.name === "NotFoundError") return false;
			log.error("USB receipt printer connection failed", error);
			this._set("USB printer connection failed: " + (error.message || "check the cable and Android USB permission."), false);
			throw error;
		}
	}

	async restore(saved = {}) {
		if (!this.supported) return false;
		try {
			const devices = await navigator.usb.getDevices();
			const device = devices.find(
				(d) =>
					(saved.vendorId ? d.vendorId === saved.vendorId : d.vendorId === AZURE_PRINTER_VENDOR) &&
					(saved.productId ? d.productId === saved.productId : d.productId === AZURE_PRINTER_PRODUCT),
			);
			if (!device) {
				this._set("USB printer permission is not active. Tap Connect USB Printer.", false);
				return false;
			}
			await this._claim(device);
			return true;
		} catch (error) {
			log.warn("USB receipt printer restore failed", error);
			this._set("USB printer is unavailable. Reconnect the cable or grant access again.", false);
			return false;
		}
	}

	async print(sale, ctx) {
		// local test mode: no printer needed, show the receipt that would be printed
		if (localPrintPreview()) return void showPrintPreview({ title: "Receipt " + sale.receipt + " (USB receipt printer)", html: receiptHtml(sale, ctx) });
		if (!this.connected) {
			const restored = await this.restore(ctx.saved || {});
			if (!restored)
				throw new Error("USB printer is not connected. Tap Printer, select the receipt printer, and allow USB access.");
		}
		const bytes = await receiptBytes(sale, ctx);
		await transferChunks(this.device, this.endpoint, bytes);
		log.info("receipt bytes sent to USB printer", { receipt: sale.receipt, bytes: bytes.length, device: this.device.productName || "USB receipt printer" });
		this._set(`${this.device.productName || "USB receipt printer"} connected and ready.`, true);
	}
}

export const receiptPrinter = new ReceiptPrinter();
