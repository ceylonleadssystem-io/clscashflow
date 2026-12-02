/**
 * The Ceylonry print helper's local service. The POS website (in the browser) cannot open a raw network connection, and the printer's own
 * web page cannot take pictures, so the browser hands the finished receipt to this service on the same computer, and it writes the bytes
 * to the printer's print port. Nothing here renders anything: the POS builds the complete ESC/POS receipt, pictures included.
 *
 *   GET  /status  -> { ok: true, name, version }
 *   POST /print   { host, bytes: <base64> } -> { ok: true, bytes } or { error } (400 bad request, 403 not allowed, 502 printer not reached)
 *
 * Safety: listens on 127.0.0.1 only; answers only the POS website (and localhost for development); prints only to addresses on the
 * shop network, on the printer port 9100, so a web page can never aim it at anything else.
 */
const http = require("node:http");
const net = require("node:net");
const { execFile, spawn } = require("node:child_process");

const PORT = 9199;
const PRINTER_PORT = 9100;
const MAX_BYTES = 4 * 1024 * 1024;
const NAME = "ceylonry-print-helper";

/** The websites allowed to print: the POS site and its subdomains, and localhost for development. `extra` adds exact origins (deploy previews). */
function allowedOrigin(origin, extra = []) {
	if (!origin) return false;
	if (extra.includes(origin)) return true;
	let u;
	try {
		u = new URL(origin);
	} catch {
		return false;
	}
	if (u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname.endsWith(".localhost")) return u.protocol === "http:" || u.protocol === "https:";
	return u.protocol === "https:" && (u.hostname === "ceylonrylabs.io" || u.hostname.endsWith(".ceylonrylabs.io"));
}

/** An address on the shop network or a .local name (the same rule as the POS), never the internet. */
function shopAddress(host) {
	const address = String(host ?? "").trim().toLowerCase();
	const p = address.split(".").map(Number);
	const ip = /^(\d{1,3}\.){3}\d{1,3}$/.test(address) && p.every((n) => n <= 255);
	const shop = ip && (p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254));
	return shop || /^[a-z0-9-]{1,63}\.local$/.test(address);
}

/** Writes `bytes` to the printer and waits until they have left this computer. */
function writeToPrinter(host, bytes, { port = PRINTER_PORT, timeout = 20000 } = {}) {
	return new Promise((resolve, reject) => {
		const socket = net.connect({ host, port });
		const fail = (error) => {
			socket.destroy();
			const code = error.code || error.message;
			const reach = `The printer at ${host} could not be reached (${code}). Check that it is switched on and on the same network.`;
			// on a Mac, a blocked app gets "no route to host" for addresses on the shop network that the shell can reach
			const mac = process.platform === "darwin" ? " If it is on, open System Settings > Privacy & Security > Local Network and switch Ceylonry Print Helper on." : "";
			reject(new Error(["ECONNREFUSED", "EHOSTUNREACH", "ENETUNREACH", "EPERM", "ETIMEDOUT", "timeout"].includes(code) ? reach + mac : `The printer at ${host} stopped part way: ${error.message}`));
		};
		socket.setTimeout(timeout, () => fail(new Error("timeout")));
		socket.once("error", fail);
		socket.once("connect", () => {
			socket.write(bytes, () => {
				// the printer's small buffer takes the last bytes a moment after they are written
				socket.end();
				setTimeout(() => {
					socket.destroy();
					resolve();
				}, 300);
			});
		});
	});
}

/**
 * Mac fallback. macOS 15 and later can block an app opened from the Dock from the shop network without ever asking, so a direct
 * connection fails (EHOSTUNREACH). The Mac's own print system is not blocked: the bytes go to a print queue for the printer (made once,
 * no password needed for an administrator) and its background service sends them on, unchanged ("lp -o raw").
 */
function printViaSystem(host, bytes, { printerPort = PRINTER_PORT } = {}) {
	const queue = "Ceylonry_" + host.replace(/[^A-Za-z0-9]/g, "_");
	const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, (error, out, err) => (error ? reject(new Error((err || error.message).trim())) : resolve(out))));
	return run("lpstat", ["-p", queue])
		.catch(() => run("lpadmin", ["-p", queue, "-E", "-v", `socket://${host}:${printerPort}`, "-m", "drv:///sample.drv/generic.ppd", "-D", `Ceylonry receipt printer ${host}`]))
		.then(
			() =>
				new Promise((resolve, reject) => {
					const lp = spawn("lp", ["-d", queue, "-o", "raw"]);
					let err = "";
					lp.stderr.on("data", (d) => (err += d));
					lp.on("error", reject);
					lp.on("close", (code) => (code === 0 ? resolve() : reject(new Error(err.trim() || "lp exited with " + code))));
					lp.stdin.end(bytes);
				}),
		);
}

const queues = new Map(); // one job at a time per printer, so two receipts never mix

function createHelper({ port = PORT, printerPort = PRINTER_PORT, origins = [], version = "0", onJob = () => {}, isPrinterAddress = shopAddress, fallback = process.platform === "darwin" ? printViaSystem : null, send = writeToPrinter } = {}) {
	const listenHosts = [`127.0.0.1:${port}`, `localhost:${port}`];
	const reply = (res, status, body, origin) => {
		const headers = { "Content-Type": "application/json", "Cache-Control": "no-store" };
		if (origin) Object.assign(headers, { "Access-Control-Allow-Origin": origin, Vary: "Origin", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" });
		res.writeHead(status, headers).end(JSON.stringify(body));
	};

	const server = http.createServer((req, res) => {
		const origin = req.headers.origin;
		const ok = allowedOrigin(origin, origins);
		// a page on another site that was tricked into pointing a name at this computer is refused by its Host
		if (!listenHosts.includes(String(req.headers.host).toLowerCase())) return reply(res, 403, { error: "Not allowed." });
		if (req.method === "OPTIONS") return ok ? (res.writeHead(204, { "Access-Control-Allow-Origin": origin, Vary: "Origin", "Access-Control-Allow-Methods": "GET, POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true", "Access-Control-Max-Age": "600" }).end()) : reply(res, 403, { error: "Not allowed." });
		if (!ok) return reply(res, 403, { error: "This website is not allowed to print." });
		if (req.method === "GET" && req.url === "/status") return reply(res, 200, { ok: true, name: NAME, version }, origin);
		if (req.method !== "POST" || req.url !== "/print") return reply(res, 404, { error: "Not found." }, origin);

		const chunks = [];
		let size = 0;
		req.on("data", (c) => {
			size += c.length;
			if (size > MAX_BYTES * 2) req.destroy();
			else chunks.push(c);
		});
		req.on("end", async () => {
			let job;
			try {
				job = JSON.parse(Buffer.concat(chunks).toString("utf8"));
			} catch {
				return reply(res, 400, { error: "The print request was not understood." }, origin);
			}
			const bytes = typeof job.bytes === "string" ? Buffer.from(job.bytes, "base64") : null;
			if (!isPrinterAddress(job.host)) return reply(res, 400, { error: "The printer address must be on your shop network, for example 192.168.1.50." }, origin);
			if (!bytes || !bytes.length || bytes.length > MAX_BYTES) return reply(res, 400, { error: "There was nothing to print, or it was too large." }, origin);
			const host = job.host.trim();
			const run = (queues.get(host) || Promise.resolve()).catch(() => {}).then(() =>
				send(host, bytes, { port: printerPort }).catch((error) => {
					// only when the shop network itself was off limits; a printer that is off or refusing is reported as it is
					if (!fallback || !/EHOSTUNREACH|EPERM|ENETUNREACH/.test(error.message)) throw error;
					return fallback(host, bytes, { printerPort }).catch((again) => {
						throw new Error(error.message + " The Mac print system could not print either: " + again.message);
					});
				}),
			);
			queues.set(host, run);
			try {
				await run;
				onJob({ host, bytes: bytes.length, ok: true });
				reply(res, 200, { ok: true, bytes: bytes.length }, origin);
			} catch (error) {
				onJob({ host, bytes: bytes.length, ok: false, error: error.message });
				reply(res, 502, { error: error.message }, origin);
			}
		});
	});
	return server;
}

module.exports = { PORT, PRINTER_PORT, NAME, allowedOrigin, shopAddress, writeToPrinter, printViaSystem, createHelper };
