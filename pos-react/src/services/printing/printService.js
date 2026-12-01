/**
 * The Ceylonry Print Service (print-service/ceylonry-print.js): a small program on one shop computer that sends print jobs to
 * Wi-Fi and Ethernet printers, which a web page cannot reach itself. Where it runs and its key are kept on each device.
 */
import { createLogger } from "../../utils/logger";

const log = createLogger("print-service");
const STORE = "ceylonry-pos-print-service";

export const DEFAULT_SERVICE_URL = "http://127.0.0.1:9321";
export const SERVICE_DOWNLOAD = "/print-service/ceylonry-print.js";

/** This device's { url, key }. */
export function serviceSettings() {
	try {
		const saved = JSON.parse(localStorage.getItem(STORE) || "{}");
		return { url: saved.url || DEFAULT_SERVICE_URL, key: saved.key || "" };
	} catch {
		return { url: DEFAULT_SERVICE_URL, key: "" };
	}
}

export const cleanSettings = ({ url, key } = {}) => ({ url: String(url || "").trim().replace(/\/+$/, ""), key: String(key || "").trim() });

export function saveServiceSettings(settings) {
	localStorage.setItem(STORE, JSON.stringify(cleanSettings(settings)));
}

/**
 * Message for a service address that cannot work ("" when fine). Only this computer, a private network address or a .local name:
 * browsers let a secure website reach those, and the key must never be sent anywhere else.
 */
export function serviceUrlError(url) {
	const wrong = "Enter the address the print service shows, for example http://127.0.0.1:9321.";
	const m = String(url || "").trim().replace(/\/+$/, "").match(/^http:\/\/([A-Za-z0-9.-]+):(\d{1,5})$/);
	if (!m || Number(m[2]) < 1 || Number(m[2]) > 65535) return wrong;
	const host = m[1].toLowerCase();
	const p = host.split(".").map(Number);
	const ip = /^(\d{1,3}\.){3}\d{1,3}$/.test(host) && p.every((n) => n <= 255);
	const local = ip && (p[0] === 127 || p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254));
	return host === "localhost" || host.endsWith(".local") || local ? "" : wrong;
}

async function request(path, init, settings) {
	const { url, key } = cleanSettings(settings);
	if (!key) throw new Error("Set up the print service on this device first: Settings > Device Manager > Printers, Print service on this device.");
	const wrong = serviceUrlError(url);
	if (wrong) throw new Error(wrong);
	let res;
	try {
		res = await fetch(url + path, { ...init, headers: { ...(init?.headers || {}), "X-Print-Key": key }, signal: globalThis.AbortSignal?.timeout?.(15000) });
	} catch (error) {
		log.warn("print service not reachable", error, { url });
		throw new Error(`The print service at ${url} could not be reached. Check that it is running on that computer, and choose Allow if the browser asks about devices on your local network.`);
	}
	const body = await res.json().catch(() => ({}));
	if (!res.ok || !body.ok) throw new Error(body.error || "The print service failed (" + res.status + ").");
	return body;
}

/** Is the service there and does it accept the key? */
export const checkService = (settings = serviceSettings()) => request("/status", {}, settings);

const toBase64 = (bytes) => {
	let binary = "";
	for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
	return btoa(binary);
};

/** Sends printer commands to the network printer { host, port }. Throws an Error with a plain explanation. */
export async function sendToPrinter({ host, port }, bytes, settings = serviceSettings()) {
	await request("/print", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ host, port, data: toBase64(bytes) }) }, settings);
	log.info("job sent through the print service", { printer: `${host}:${port}`, bytes: bytes.length });
}
