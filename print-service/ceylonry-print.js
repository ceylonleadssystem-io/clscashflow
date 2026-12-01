#!/usr/bin/env node
/**
 * Ceylonry Print Service: lets the web POS print on Xprinter (and other ESC/POS) printers over Wi-Fi or Ethernet.
 * A web page cannot open a network connection to a printer, so the POS hands the printer commands to this small service and the
 * service sends them to the printer's IP address. One file, no installation beyond Node.js:
 *
 *   node ceylonry-print.js          the POS on this computer can print (address http://127.0.0.1:9321)
 *   node ceylonry-print.js --lan    other devices on the shop network can print through this computer too
 *   node ceylonry-print.js --local  back to this computer only
 *
 * Safety: only the Ceylonry websites may call it from a browser, every call needs the service key (made on the first start and kept
 * in ceylonry-print.config.json beside this file), and it only sends to private network addresses on printer ports.
 */
"use strict";
const crypto = require("crypto");
const dns = require("dns");
const fs = require("fs");
const http = require("http");
const net = require("net");
const os = require("os");
const path = require("path");

const VERSION = "1.0.0";
const SERVICE_PORT = 9321;
const PRINTER_PORTS = [9100, 9101, 9102, 9103];
const MAX_JOB_BYTES = 2 * 1024 * 1024;
const SITE = /^https:\/\/([a-z0-9-]+\.)?ceylonrylabs\.io$/i;

/** A printer lives on the shop network: 10.x, 172.16-31.x, 192.168.x or a link-local address. */
function privateAddress(ip) {
	const p = String(ip).split(".").map(Number);
	if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
	return p[0] === 10 || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) || (p[0] === 192 && p[1] === 168) || (p[0] === 169 && p[1] === 254);
}

const fail = (status, message) => Object.assign(new Error(message), { status });

function sendToPrinter(address, port, bytes, timeoutMs) {
	return new Promise((resolve, reject) => {
		const socket = net.connect({ host: address, port });
		let done = false;
		const finish = (error) => {
			if (done) return;
			done = true;
			socket.destroy();
			if (error) reject(error);
			else resolve();
		};
		socket.setTimeout(timeoutMs, () => finish(new Error("timed out")));
		socket.on("error", finish);
		// printers often keep the connection open, so the job is done once the bytes have left and had a moment to arrive
		socket.once("connect", () => socket.end(bytes, () => setTimeout(finish, 250)));
	});
}

const sameKey = (a, b) => {
	const hash = (v) => crypto.createHash("sha256").update(String(v || "")).digest();
	return crypto.timingSafeEqual(hash(a), hash(b));
};

function readJson(req, limit) {
	return new Promise((resolve, reject) => {
		const parts = [];
		let size = 0;
		req.on("data", (chunk) => {
			size += chunk.length;
			if (size > limit) {
				reject(fail(413, "The print job is too large."));
				req.destroy();
			} else parts.push(chunk);
		});
		req.on("end", () => {
			try {
				resolve(JSON.parse(Buffer.concat(parts).toString("utf8") || "{}"));
			} catch {
				reject(fail(400, "The request could not be read."));
			}
		});
		req.on("error", reject);
	});
}

/**
 * The HTTP server. options: key (required), origins (extra allowed website addresses), allowAddress, ports and timeoutMs
 * (the last three are for tests).
 */
function createServer({ key, origins = [], allowAddress = privateAddress, ports = PRINTER_PORTS, timeoutMs = 8000, log = () => {} }) {
	if (!key) throw new Error("A service key is required.");
	const queues = new Map(); // one job at a time per printer, so two tickets never mix

	async function print(body) {
		const host = String(body.host || "").trim();
		const port = Number(body.port || 9100);
		if (!/^[A-Za-z0-9.-]{1,253}$/.test(host)) throw fail(400, "The printer address is not valid.");
		if (!ports.includes(port)) throw fail(400, `Port ${port} is not a printer port (use ${ports.join(", ")}).`);
		const bytes = Buffer.from(String(body.data || ""), "base64");
		if (!bytes.length || bytes.length > MAX_JOB_BYTES) throw fail(400, "The print job is empty or too large.");
		let address;
		try {
			address = (await dns.promises.lookup(host, { family: 4 })).address;
		} catch {
			throw fail(502, `The printer name ${host} was not found on this network. Use its IP address.`);
		}
		if (!allowAddress(address)) throw fail(403, `${host} is not an address on the shop network.`);
		const where = `${address}:${port}`;
		const job = (queues.get(where) || Promise.resolve()).catch(() => {}).then(() => sendToPrinter(address, port, bytes, timeoutMs));
		queues.set(where, job);
		try {
			await job;
		} catch (error) {
			log(`could not print on ${where}: ${error.message}`);
			throw fail(502, `The printer at ${host}:${port} could not be reached. Check that it is switched on, on the same network, and that the address is right.`);
		} finally {
			if (queues.get(where) === job) queues.delete(where);
		}
		log(`printed ${bytes.length} bytes on ${where}`);
	}

	return http.createServer(async (req, res) => {
		const origin = req.headers.origin;
		const send = (status, body) => {
			res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
			res.end(body === undefined ? "" : JSON.stringify(body));
		};
		if (origin) {
			if (!SITE.test(origin) && !origins.includes(origin)) return send(403, { ok: false, error: "This website may not use the print service." });
			res.setHeader("Access-Control-Allow-Origin", origin);
			res.setHeader("Vary", "Origin");
			res.setHeader("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
			res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-Print-Key");
			res.setHeader("Access-Control-Allow-Private-Network", "true");
			res.setHeader("Access-Control-Max-Age", "600");
		}
		if (req.method === "OPTIONS") return send(204);
		try {
			if (!sameKey(req.headers["x-print-key"], key)) throw fail(401, "The service key is not correct.");
			if (req.method === "GET" && req.url === "/status") return send(200, { ok: true, service: "ceylonry-print", version: VERSION });
			if (req.method === "POST" && req.url === "/print") {
				await print(await readJson(req, Math.ceil(MAX_JOB_BYTES * 1.4)));
				return send(200, { ok: true });
			}
			throw fail(404, "Not found.");
		} catch (error) {
			send(error.status || 500, { ok: false, error: error.status ? error.message : "The print service failed." });
		}
	});
}

/** Reads the settings file beside this program, making the key the first time. `args` can switch network access on or off. */
function loadConfig(file, args = []) {
	let saved = {};
	try {
		saved = JSON.parse(fs.readFileSync(file, "utf8"));
	} catch (error) {
		if (error.code !== "ENOENT") throw new Error(`${file} could not be read. Fix or delete it and start again.`);
	}
	const config = {
		key: saved.key || crypto.randomBytes(12).toString("base64url"),
		port: Number(saved.port) || SERVICE_PORT,
		lan: args.includes("--lan") ? true : args.includes("--local") ? false : !!saved.lan,
		origins: Array.isArray(saved.origins) ? saved.origins : [],
	};
	if (JSON.stringify(config) !== JSON.stringify(saved)) fs.writeFileSync(file, JSON.stringify(config, null, 2) + "\n", { mode: 0o600 });
	return config;
}

const lanAddresses = () =>
	Object.values(os.networkInterfaces())
		.flat()
		.filter((i) => i && i.family === "IPv4" && !i.internal && privateAddress(i.address))
		.map((i) => i.address);

function main() {
	const config = loadConfig(path.join(__dirname, "ceylonry-print.config.json"), process.argv.slice(2));
	const stamp = (text) => console.log(new Date().toLocaleTimeString() + "  " + text);
	const server = createServer({ ...config, log: stamp });
	server.on("error", (error) => {
		console.error(error.code === "EADDRINUSE" ? `Port ${config.port} is in use. Is the print service already running?` : error.message);
		process.exit(1);
	});
	server.listen(config.port, config.lan ? "0.0.0.0" : "127.0.0.1", () => {
		console.log(`\nCeylonry Print Service ${VERSION} is running. Keep this window open.\n`);
		console.log("In the POS: Settings > Device Manager > Printers > Print service on this device");
		console.log(`  Service key:                 ${config.key}`);
		console.log(`  Address on this computer:    http://127.0.0.1:${config.port}`);
		if (config.lan) for (const ip of lanAddresses()) console.log(`  Address for other devices:   http://${ip}:${config.port}`);
		else console.log("  Other devices:               start with --lan to let them print through this computer");
		console.log("");
	});
}

if (require.main === module) main();
module.exports = { createServer, loadConfig, privateAddress, PRINTER_PORTS, VERSION };
