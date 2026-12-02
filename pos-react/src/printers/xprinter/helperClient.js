/**
 * The Ceylonry Print Helper, a tray app on the same computer (printers/xprinter/helper/ in the repository). When it is running, a network receipt goes
 * to it complete, pictures included, and it writes the bytes to the printer's print port. Without it, networkPrinter.js prints
 * text only. The helper answers on this computer only, so there is nothing to configure.
 */
import { createLogger } from "../../utils/logger";

const log = createLogger("print-helper");

export const HELPER_URL = "http://127.0.0.1:9199";
/** The installers, built by .github/workflows/build-helper.yml and served by the site itself (printers/xprinter/scripts/fetch-helper-installers.mjs copies them in at deploy). */
const RELEASE = "https://ceylonrylabs.io/downloads/print-helper/";
export const HELPER_DOWNLOADS = [
	{ id: "win", label: "Windows", url: RELEASE + "Ceylonry-Print-Helper-win-x64.exe" },
	{ id: "mac-arm64", label: "Mac (Apple chip)", url: RELEASE + "Ceylonry-Print-Helper-mac-arm64.dmg" },
	{ id: "mac-x64", label: "Mac (Intel)", url: RELEASE + "Ceylonry-Print-Helper-mac-x64.dmg" },
];
const SEEN_MS = 5000; // a receipt does not ask again within this time
let seen = { at: 0, up: false };

/** Whether the helper answers right now (asked at most once every few seconds). */
export async function helperRunning() {
	if (Date.now() - seen.at < SEEN_MS) return seen.up;
	let up = false;
	try {
		const res = await fetch(HELPER_URL + "/status", { cache: "no-store", signal: globalThis.AbortSignal?.timeout?.(1500) });
		up = res.ok && (await res.json()).name === "ceylonry-print-helper";
	} catch {
		up = false;
	}
	seen = { at: Date.now(), up };
	return up;
}

const base64 = (bytes) => {
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(text);
};

/** Sends printer commands to the printer { host } through the helper. Throws an Error with a plain explanation. */
export async function sendViaHelper({ host }, bytes) {
	let res;
	try {
		res = await fetch(HELPER_URL + "/print", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ host, bytes: base64(bytes) }), signal: globalThis.AbortSignal?.timeout?.(60000) });
	} catch (error) {
		seen = { at: 0, up: false };
		log.error("print helper not reached", error);
		throw new Error("The Ceylonry Print Helper is not running on this computer. Start it from the tray icon (Windows notification area or Mac menu bar), or set this printer's helper option to Automatic.");
	}
	const body = await res.json().catch(() => ({}));
	if (!res.ok) {
		log.error("print helper could not print", new Error(body.error || String(res.status)), { printer: host });
		throw new Error(body.error || "The print helper could not print.");
	}
	log.info("job sent through the print helper", { printer: host, bytes: bytes.length });
}
