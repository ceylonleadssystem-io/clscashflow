/**
 * What kind of unit a browser is running on (pure), so the same till is recognised after its browser storage was cleared and does
 * not get a second entry in Settings > Device Manager. A browser cannot read its computer's name, so `label` (for example
 * "Windows desktop · Chrome") is the suggested description; the device keeps its "Register N" name, which staff can rename.
 */
import { receiptPrinterId } from "./devices";

/** How often a device that is in use refreshes its "last seen" time. */
export const SEEN_EVERY_MS = 20 * 60 * 1000;

const list = (v) => (Array.isArray(v) ? v : []);

/** { type: phone | tablet | desktop, os, browser, screen: "1920x1080" (long side first, so turning it does not matter), label }. */
export function deviceProfile(nav = navigator, scr = screen) {
	const ua = nav.userAgent || "";
	const touch = nav.maxTouchPoints > 1;
	const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && touch); // iPadOS reports itself as a Mac
	const os = /Windows/.test(ua) ? "Windows" : ipad ? "iPadOS" : /iPhone|iPod/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /CrOS/.test(ua) ? "ChromeOS" : /Mac OS X|Macintosh/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : nav.userAgentData?.platform || "Unknown";
	const type = os === "iPadOS" ? "tablet" : os === "iOS" ? "phone" : os === "Android" ? (/Mobile/.test(ua) || nav.userAgentData?.mobile ? "phone" : "tablet") : "desktop";
	const browser = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Firefox\/|FxiOS/.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
	const w = Number(scr?.width) || 0;
	const h = Number(scr?.height) || 0;
	return { type, os, browser, screen: Math.max(w, h) + "x" + Math.min(w, h), label: `${os} ${type} · ${browser}` };
}

const KEYS = ["type", "os", "browser", "screen"];
export const sameProfile = (a, b) => !!a && !!b && KEYS.every((k) => a[k] && a[k] === b[k]);

/** Devices already in the list that look like this unit (same type, OS, browser and screen), most recently seen first. */
export const lookalikes = (devices, profile, deviceId) =>
	list(devices)
		.filter((d) => d.id !== deviceId && sameProfile(d.profile, profile))
		.sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0));

/** "just now", "12 min ago", "3 h ago", "2 days ago", or "not seen yet" for a device that has no time saved. */
export function seenText(lastSeen, now = Date.now()) {
	if (!lastSeen) return "not seen yet";
	const min = Math.max(0, Math.round((now - lastSeen) / 60000));
	if (min < 2) return "just now";
	if (min < 60) return min + " min ago";
	if (min < 1440) return Math.round(min / 60) + " h ago";
	const d = Math.round(min / 1440);
	return d + (d === 1 ? " day ago" : " days ago");
}

/**
 * One device entry instead of two: the entry `fromId` (name, kind, receipt letter, location, printers) moves onto the id `toId`, and
 * the entry that had that id is dropped (its printers too, when `fromId` has some). Returns the settings patch, or null when
 * `fromId` is not in the list.
 */
export function rekeyDevice(settings = {}, fromId, toId) {
	const rows = list(settings.posDevices);
	const from = rows.find((d) => d.id === fromId);
	if (!from || fromId === toId) return null;
	const to = rows.find((d) => d.id === toId);
	const seen = Math.max(from.lastSeen || 0, to?.lastSeen || 0);
	const merged = { ...from, id: toId, profile: to?.profile || from.profile, ...(seen ? { lastSeen: seen } : {}) };
	const posDevices = rows.filter((d) => d.id !== toId).map((d) => (d.id === fromId ? merged : d));
	const printers = list(settings.devicePrinters);
	const old = receiptPrinterId(fromId);
	const id = (v) => (v === old ? receiptPrinterId(toId) : v);
	const moves = printers.some((p) => p.deviceId === fromId);
	const devicePrinters = moves
		? printers
				.filter((p) => p.deviceId !== toId)
				.map((p) => (p.deviceId === fromId ? { ...p, deviceId: toId, id: id(p.id), backupPrinterId: id(p.backupPrinterId), duplicateToPrinterId: id(p.duplicateToPrinterId) } : p))
		: printers;
	const labelPrinters = { ...(settings.labelPrinters || {}) };
	if (labelPrinters[fromId]) {
		labelPrinters[toId] = labelPrinters[fromId];
		delete labelPrinters[fromId];
	}
	return { posDevices, devicePrinters, labelPrinters };
}
