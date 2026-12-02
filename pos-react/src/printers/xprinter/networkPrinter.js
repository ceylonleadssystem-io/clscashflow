/**
 * Wi-Fi and Ethernet receipt printers, printed straight from the browser with nothing to install. These printers (Xprinter and others
 * with the same network module) serve a small web page whose "Printer Test" form prints whatever it is given, also raw ESC/POS bytes
 * written in hex. The POS sends a job through that form in small parts. No pictures are sent: picture data stops the printer's network
 * module answering until it is switched off and on. A logo is instead stored in the printer once (printers/xprinter/scripts/load-printer-logo.mjs) and
 * printed with a few bytes. The printer answers without CORS headers, so the browser can tell
 * that it could not reach the printer, but not whether paper came out. Chrome and Edge ask once to allow devices on the local network;
 * Safari (iPad, iPhone) does not let a secure website reach a printer.
 */
import { createLogger } from "../../utils/logger";

const log = createLogger("network-printer");

/** Bytes per request: the form takes 1024 characters, and each byte is two hex digits and a space. */
export const PART_BYTES = 300;
const PAUSE_MS = 150; // a short rest between parts, so the printer's small network module keeps up
const FIRST_WAIT_MS = 30000; // the browser may be waiting for the person to press Allow
const WAIT_MS = 10000;

const hex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, "0").toUpperCase()).join(" ");

/** The addresses that print `bytes` on the printer at `host`, in order. */
export function printUrls(host, bytes) {
	const urls = [];
	for (let at = 0; at < bytes.length; at += PART_BYTES)
		urls.push(`http://${host}/prt_test.htm?${new URLSearchParams({ content: hex(bytes.subarray(at, at + PART_BYTES)), hex_mode: "on", Send: " Print Test " })}`);
	return urls;
}

const rest = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const queues = new Map(); // one job at a time per printer, so the parts of two receipts never mix

async function send(host, bytes) {
	const urls = printUrls(host, bytes);
	for (let i = 0; i < urls.length; i++) {
		if (i) await rest(PAUSE_MS);
		try {
			await fetch(urls[i], { mode: "no-cors", cache: "no-store", targetAddressSpace: "local", signal: globalThis.AbortSignal?.timeout?.(i ? WAIT_MS : FIRST_WAIT_MS) });
		} catch (error) {
			log.error("network printer not reached", error, { printer: host, part: i + 1, parts: urls.length });
			throw new Error(
				i
					? `The printer at ${host} stopped answering part way. Check the paper that came out, then print again.`
					: `The printer at ${host} could not be reached. Check that it is switched on, on the same network, and that the address is right. If the browser asks about devices on your local network, choose Allow. Use Chrome or Edge: iPad and iPhone cannot print this way.`,
			);
		}
	}
	log.info("job sent to the network printer", { printer: host, bytes: bytes.length, parts: urls.length });
}

/** Sends printer commands to the network printer { host }. Throws an Error with a plain explanation. */
export function sendToPrinter({ host }, bytes) {
	const job = (queues.get(host) || Promise.resolve()).catch(() => {}).then(() => send(host, bytes));
	queues.set(host, job);
	return job;
}
