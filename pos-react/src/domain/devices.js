/**
 * Device Manager (pure): the POS devices of a business (registers and order pads) and the printers set up on each one.
 * Devices register themselves the first time a signed-in browser opens the POS (settings.posDevices); a device's printers are
 * settings.devicePrinters, one list for the business. USB access is granted per browser, so a printer is always used by the device
 * it belongs to: connect it on that device. A device without a setup keeps the existing behaviour (Settings, Receipt Printing and the
 * Stations page), so nothing changes until someone configures its printers.
 */
import { printerModelId } from "../printers";
import { stationPrinter } from "./kitchenStations";

export const DEVICE_KINDS = [
	{ value: "register", label: "Register" },
	{ value: "orderpad", label: "Order pad" },
];
export const RECEIPT_CONNECTIONS = [
	{ value: "default", label: "As set in Receipt Printing" },
	{ value: "system", label: "System print dialog" },
	{ value: "usb", label: "USB print" },
	{ value: "wifi", label: "Xprinter Wireless (Wi-Fi)" },
	{ value: "ethernet", label: "Xprinter Ethernet (LAN)" },
];
export const KITCHEN_CONNECTIONS = [
	{ value: "none", label: "No printer (tickets stay in the Order Queue)" },
	{ value: "system", label: "System print dialog" },
	{ value: "usb", label: "USB print" },
	{ value: "wifi", label: "Xprinter Wireless (Wi-Fi)" },
	{ value: "ethernet", label: "Xprinter Ethernet (LAN)" },
];
/** A Wi-Fi or Ethernet printer, printed through its own web page (printers/xprinter/networkPrinter.js). */
export const isNetworkKind = (kind) => kind === "wifi" || kind === "ethernet";
/** The label printer of a device: USB (the default), or a Wi-Fi / Ethernet one printed through the print helper. */
export const LABEL_CONNECTIONS = [
	{ value: "usb", label: "USB print" },
	{ value: "wifi", label: "Xprinter Wireless (Wi-Fi)" },
	{ value: "ethernet", label: "Xprinter Ethernet (LAN)" },
];
/** How labels print on this device: { kind, model, host? }. Kept in settings.labelPrinters, one entry per device; none = USB. */
export function labelConnection(settings = {}, deviceId = "") {
	const p = settings.labelPrinters?.[deviceId] || {};
	const model = printerModelId(p.model);
	return isNetworkKind(p.kind) && !networkError(p) ? { kind: p.kind, host: p.host.trim(), model } : { kind: "usb", model };
}
/** What labelPrinter's print and calibrate calls are given: the remembered USB printer, plus `network` when this device's is on the network. */
export function labelTarget(settings = {}, deviceId = "") {
	const c = labelConnection(settings, deviceId);
	return { ...(settings.barcodePrinter || {}), ...(c.host ? { network: { host: c.host } } : {}) };
}

/** A connection the POS sends the printer commands to itself, without the print dialog. */
export const isDirectKind = (kind) => kind === "usb" || isNetworkKind(kind);

/**
 * Message for a network printer address that cannot be used ("" when fine). Only an address on the shop network (or a .local name):
 * browsers let the website reach those, and receipts must never be sent anywhere else.
 */
export function networkError({ host } = {}) {
	const address = String(host ?? "").trim().toLowerCase();
	const p = address.split(".").map(Number);
	const ip = /^(\d{1,3}\.){3}\d{1,3}$/.test(address) && p.every((n) => n <= 255);
	const shop = ip && (p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254));
	return shop || /^[a-z0-9-]{1,63}\.local$/.test(address) ? "" : "Enter the printer's IP address on your network, for example 192.168.1.50.";
}

export const MAX_COPIES = 5;
export const MAX_NAME = 40;

const text = (v, max = MAX_NAME) => String(v ?? "").trim().slice(0, max);
const list = (v) => (Array.isArray(v) ? v : []);

export const receiptPrinterId = (deviceId) => "rcpt-" + deviceId;

// ------------------------------------------------------------------------------------------ devices ----
/** A receipt letter as stored: one or two capital letters, or "" for the plain ORD numbers. */
const SERIES = /^[A-Z]{1,2}$/;
export const cleanSeries = (v) => String(v ?? "").trim().toUpperCase();
const device = (d) => ({ id: String(d.id), name: text(d.name), kind: d.kind === "orderpad" ? "orderpad" : "register", locationId: String(d.locationId || ""), series: SERIES.test(cleanSeries(d.series)) ? cleanSeries(d.series) : "", profile: d.profile && typeof d.profile === "object" ? d.profile : null, lastSeen: Number(d.lastSeen) || 0 });

/** The devices of a location (all of them for "all" / no location). A device saved without a location shows everywhere. */
export function devicesOf(settings = {}, locationId = "") {
	return list(settings.posDevices)
		.filter((d) => d && d.id && text(d.name))
		.map(device)
		.filter((d) => !locationId || locationId === "all" || !d.locationId || d.locationId === locationId);
}

/** The receipt letter of a device ("" when it has none). */
export const seriesFor = (settings, deviceId) => devicesOf(settings).find((d) => d.id === deviceId)?.series || "";

/** 1 = B, 2 = C ... 25 = Z, then AA, AB ... (A is left for the owner: it reads like "the first register", which keeps plain numbers). */
const letterAt = (n) => (n < 26 ? String.fromCharCode(65 + n) : String.fromCharCode(64 + Math.floor(n / 26)) + String.fromCharCode(65 + (n % 26)));

/**
 * The saved devices with default receipt letters, so no two share a number series: letters already chosen are kept (the first holder
 * of a repeated one), one device stays without a letter (the first, in the order they were added) and the others get the next free
 * letter. The same list always gives the same result. Returns `devices` itself when nothing needs a letter.
 */
export function withReceiptLetters(devices) {
	const real = (d) => d && d.id && text(d.name);
	const holder = new Map(); // letter -> id of the device that keeps it
	for (const d of list(devices).filter(real)) {
		const letter = cleanSeries(d.series);
		if (SERIES.test(letter) && !holder.has(letter)) holder.set(letter, d.id);
	}
	let plain = false;
	let n = 1;
	let changed = false;
	const next = list(devices).map((d) => {
		if (!real(d) || holder.get(cleanSeries(d.series)) === d.id) return d;
		if (!plain) {
			plain = true;
			if (!d.series) return d;
			changed = true;
			return { ...d, series: "" };
		}
		while (holder.has(letterAt(n))) n++;
		holder.set(letterAt(n), d.id);
		changed = true;
		return { ...d, series: letterAt(n) };
	});
	return changed ? next : devices;
}

/** Message for a receipt letter that cannot be used ("" when fine; no letter is allowed). */
export function seriesError(settings, { id, series }) {
	const letter = cleanSeries(series);
	if (!letter) return "";
	if (!SERIES.test(letter)) return "Use one or two letters, for example B.";
	const other = devicesOf(settings).find((d) => d.id !== id && d.series === letter);
	return other ? other.name + " already uses the letter " + letter + "." : "";
}

export function deviceNameError(settings, { id, name }) {
	const clean = text(name);
	if (!clean) return "Enter a name.";
	if (list(settings.posDevices).some((d) => d.id !== id && text(d.name).toLowerCase() === clean.toLowerCase())) return "There is already a device called " + clean + ".";
	return "";
}

// ----------------------------------------------------------------------------------------- printers ----
function connection(role, c = {}) {
	const kinds = (role === "receipt" ? RECEIPT_CONNECTIONS : KITCHEN_CONNECTIONS).map((k) => k.value);
	const kind = kinds.includes(c.kind) ? c.kind : role === "receipt" ? "default" : "none";
	if (kind === "usb") return stationPrinter({ printer: { kind, usb: c.usb } });
	if (!isNetworkKind(kind)) return { kind };
	// an address that cannot be used is kept as typed (cut to size) so the form can show what is wrong
	// storedLogo: support has loaded the business logo into the printer's own memory, so receipts ask the printer to print it
	return { kind, host: String(c.host ?? "").trim().slice(0, 253), ...(c.storedLogo ? { storedLogo: true } : {}) };
}

/** A printer as stored: known fields only, values kept inside their limits. */
export function normalizePrinter(p = {}) {
	const role = p.role === "kitchen" ? "kitchen" : "receipt";
	const copies = Math.round(Number(p.receiptCopies));
	return {
		id: String(p.id),
		deviceId: String(p.deviceId),
		role,
		model: printerModelId(p.model),
		name: role === "receipt" ? "Receipt printer" : text(p.name), // a kitchen printer is named after its station
		connection: connection(role, p.connection),
		stationId: role === "kitchen" ? String(p.stationId || "") : "",
		receiptCopies: role === "receipt" ? (copies >= 1 && copies <= MAX_COPIES ? copies : 1) : 1,
		printFromThisDevice: p.printFromThisDevice !== false,
		backupPrinterId: role === "kitchen" ? String(p.backupPrinterId || "") : "",
		duplicateToPrinterId: role === "kitchen" ? String(p.duplicateToPrinterId || "") : "",
	};
}

/** The printers of a device: its Receipt printer first (a default one when none was saved), then the kitchen printers. */
export function printersOf(settings = {}, deviceId = "") {
	const mine = list(settings.devicePrinters).filter((p) => p && p.id && p.deviceId === deviceId).map(normalizePrinter);
	const receipt = mine.find((p) => p.role === "receipt") || normalizePrinter({ id: receiptPrinterId(deviceId), deviceId, role: "receipt" });
	return [receipt, ...mine.filter((p) => p.role === "kitchen")];
}

/** Why a printer cannot be saved ("" when it can). `siblings` are the other printers of the same device. */
export function printerError(p, siblings = [], stations = []) {
	if (p.role === "kitchen") {
		if (!p.stationId) return "Choose the station this printer serves.";
		if (!stations.some((s) => s.id === p.stationId)) return "That station no longer exists. Choose another.";
	}
	const copies = Number(p.receiptCopies);
	if (p.role === "receipt" && !(Number.isInteger(copies) && copies >= 1 && copies <= MAX_COPIES)) return `Receipt copies must be a whole number from 1 to ${MAX_COPIES}.`;
	if (p.connection?.kind === "usb" && !p.connection.usb) return "Connect the USB printer first, or choose another connection.";
	if (isNetworkKind(p.connection?.kind)) {
		const wrong = networkError(p.connection);
		if (wrong) return wrong;
	}
	const ids = new Set(siblings.map((s) => s.id));
	for (const [field, label] of [["backupPrinterId", "Backup"], ["duplicateToPrinterId", "Duplicate"]]) {
		const target = p[field];
		if (!target) continue;
		if (target === p.id) return label + " printer cannot be the printer itself.";
		if (!ids.has(target)) return label + " printer must be another printer of this device.";
	}
	// following the backups from this printer must never come back to it
	const byId = new Map(siblings.map((s) => [s.id, s]));
	for (let at = p.backupPrinterId, hops = 0; at && hops <= siblings.length; hops++) {
		if (at === p.id) return "The backup printers form a loop. Choose a different backup.";
		at = byId.get(at)?.backupPrinterId;
	}
	return "";
}

/**
 * The printers copied to another device: new ids, USB connections dropped (USB access belongs to the browser it was granted in),
 * backup and duplicate links kept between the copies.
 */
export function copyPrinters(printers, toDeviceId, newId) {
	const ids = new Map(printers.map((p) => [p.id, p.role === "receipt" ? receiptPrinterId(toDeviceId) : newId()]));
	return printers.map((p) =>
		normalizePrinter({
			...p,
			id: ids.get(p.id),
			deviceId: toDeviceId,
			connection: p.connection.kind === "usb" ? { kind: p.role === "receipt" ? "default" : "none" } : p.connection,
			backupPrinterId: ids.get(p.backupPrinterId) || "",
			duplicateToPrinterId: ids.get(p.duplicateToPrinterId) || "",
		}),
	);
}

// ---------------------------------------------------------------------------------------- printing ----
/** How receipts print on this device: { kind: "default" | "system" | "usb" | "wifi" | "ethernet", usb?, host?, copies, print }. "default" = the Receipt Printing settings. */
export function receiptPlan(settings, deviceId) {
	const p = printersOf(settings, deviceId)[0];
	const { kind, usb, host, storedLogo } = p.connection;
	return { kind, usb, ...(isNetworkKind(kind) ? { host, ...(storedLogo ? { storedLogo } : {}) } : {}), copies: p.receiptCopies, print: p.printFromThisDevice };
}

const asStation = (p, station) => ({ ...station, type: "printer", printer: p.connection });

/**
 * How a kitchen ticket of `station` prints on this device, or null when the device has no printer for it (the station's own printer
 * then prints it, as before). { print: false } = log only; backup and duplicate are station-like objects the ticket can also go to.
 */
export function ticketPlan(settings, deviceId, station) {
	const mine = printersOf(settings, deviceId).filter((p) => p.role === "kitchen");
	const primary = mine.find((p) => p.stationId === station.id);
	if (!primary) return null;
	const pick = (id) => {
		const p = mine.find((x) => x.id === id);
		return p ? asStation(p, station) : null;
	};
	return { print: primary.printFromThisDevice, primary: asStation(primary, station), backup: pick(primary.backupPrinterId), duplicate: pick(primary.duplicateToPrinterId) };
}

/** Printer stations that nothing prints for: no printer chosen on the Stations page and none on any device. */
export function stationsWithoutPrinter(settings, stations = []) {
	const served = new Set(list(settings.devicePrinters).filter((p) => p && p.role === "kitchen" && normalizePrinter(p).connection.kind !== "none").map((p) => p.stationId));
	return stations.filter((s) => s.type === "printer" && (s.printer?.kind || "none") === "none" && !served.has(s.id));
}

/**
 * What to tell staff when a receipt fell back to USB because this device has no setup of its own ("" when it has one): which device
 * they are on, where a network printer is set, and where to change it.
 */
export function receiptSetupHint(settings, deviceId) {
	if (receiptPlan(settings, deviceId).kind !== "default") return "";
	const devices = devicesOf(settings);
	const me = devices.find((d) => d.id === deviceId)?.name || "this device";
	const others = devices.filter((d) => d.id !== deviceId && isNetworkKind(receiptPlan(settings, d.id).kind)).map((d) => d.name);
	return (
		`\n\nThis device (${me}) is not set to print on a network printer` +
		(others.length ? `: a network receipt printer is set on ${others.join(", ")} only.` : ".") +
		` To use one here, open Settings > Device Manager > Printers, choose ${me}, edit Receipt printer, pick Xprinter Wireless or Ethernet, enter the address and press Save.`
	);
}

/** One line saying how a printer is connected. */
export function connectionLabel(p) {
	const c = p.connection;
	if (c.kind === "usb") return c.usb?.productName || "USB printer";
	if (c.kind === "system") return "System print dialog";
	if (isNetworkKind(c.kind)) return (c.kind === "wifi" ? "Xprinter Wireless " : "Xprinter Ethernet ") + c.host;
	return p.role === "receipt" ? "As set in Receipt Printing" : "Not connected";
}
