/**
 * Support tool: store a shop's logo in a network receipt printer's memory (ESC/POS FS q), once per printer. The POS then prints it
 * with a few bytes (Settings > Device Manager > Receipt printer > "Print the logo stored in this printer"). It replaces any logo
 * already stored. Run it on a computer on the same network, with the printer switched on and idle:
 *
 *   node printers/xprinter/scripts/load-printer-logo.mjs 192.168.1.50 logo.png [width in dots, default 320]
 *
 * The picture must be an 8-bit PNG (not interlaced). Dark parts print; white margins are cut off.
 */
import { readFileSync } from "node:fs";
import net from "node:net";
import { inflateSync } from "node:zlib";
import { pathToFileURL } from "node:url";

/** { width, height, dark(x, y) } of an 8-bit grey, RGB or RGBA PNG; transparent dots are white. */
export function readPng(data) {
	if (data.subarray(0, 8).toString("hex") !== "89504e470d0a1a0a") throw new Error("That file is not a PNG picture.");
	let width = 0;
	let height = 0;
	let bpp = 0;
	const idat = [];
	for (let at = 8; at < data.length; ) {
		const length = data.readUInt32BE(at);
		const kind = data.toString("latin1", at + 4, at + 8);
		const body = data.subarray(at + 8, at + 8 + length);
		if (kind === "IHDR") {
			width = body.readUInt32BE(0);
			height = body.readUInt32BE(4);
			bpp = { 0: 1, 2: 3, 4: 2, 6: 4 }[body[9]];
			if (body[8] !== 8 || !bpp || body[12] !== 0) throw new Error("Save the logo as an ordinary 8-bit PNG (not indexed, not interlaced).");
		} else if (kind === "IDAT") idat.push(body);
		at += 12 + length;
	}
	const raw = inflateSync(Buffer.concat(idat));
	const stride = width * bpp;
	const pixels = Buffer.alloc(stride * height);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)];
		for (let x = 0; x < stride; x++) {
			const a = x >= bpp ? pixels[y * stride + x - bpp] : 0;
			const b = y ? pixels[(y - 1) * stride + x] : 0;
			const c = y && x >= bpp ? pixels[(y - 1) * stride + x - bpp] : 0;
			const p = a + b - c;
			const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
			const add = [0, a, b, (a + b) >> 1, paeth][filter] || 0;
			pixels[y * stride + x] = (raw[y * (stride + 1) + 1 + x] + add) & 255;
		}
	}
	const dark = (x, y) => {
		const o = y * stride + x * bpp;
		if ((bpp === 4 || bpp === 2) && pixels[o + bpp - 1] < 40) return false;
		const grey = bpp < 3 ? pixels[o] : 0.299 * pixels[o] + 0.587 * pixels[o + 1] + 0.114 * pixels[o + 2];
		return grey < 160;
	};
	return { width, height, dark };
}

/** The FS q command that stores the picture as the printer's logo number 1, `wide` dots wide. */
export function storeLogoCommand({ width, height, dark }, wide = 320) {
	let x0 = width, x1 = 0, y0 = height, y1 = 0;
	for (let y = 0; y < height; y++)
		for (let x = 0; x < width; x++)
			if (dark(x, y)) [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x + 1), Math.min(y0, y), Math.max(y1, y + 1)];
	if (x1 <= x0) throw new Error("The picture has nothing dark to print.");
	const cropW = x1 - x0;
	const cropH = y1 - y0;
	// at most 576 dots wide (80 mm paper) and 256 high
	const scale = Math.min(Math.min(576, Math.max(8, wide)) / cropW, 256 / cropH);
	const outW = Math.max(1, Math.round(cropW * scale));
	const outH = Math.max(1, Math.round(cropH * scale));
	const cols = Math.ceil(outW / 8); // the command counts both sides in groups of 8 dots
	const rows = Math.ceil(outH / 8);
	const left = Math.floor((cols * 8 - outW) / 2);
	const data = [];
	for (let x = 0; x < cols * 8; x++)
		for (let r = 0; r < rows; r++) {
			let byte = 0;
			for (let bit = 0; bit < 8; bit++) {
				const px = x - left;
				const py = r * 8 + bit;
				if (px >= 0 && px < outW && py < outH && dark(x0 + Math.min(cropW - 1, Math.floor((px + 0.5) / scale)), y0 + Math.min(cropH - 1, Math.floor((py + 0.5) / scale)))) byte |= 128 >> bit;
			}
			data.push(byte);
		}
	return Buffer.from([28, 113, 1, cols & 255, cols >> 8, rows & 255, rows >> 8, ...data]);
}

async function main([host, file, wide]) {
	if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(host || "") || !file) throw new Error("Use: node printers/xprinter/scripts/load-printer-logo.mjs <printer address> <logo.png> [width in dots]");
	const command = storeLogoCommand(readPng(readFileSync(file)), Number(wide) || 320);
	await new Promise((resolve, reject) => {
		const socket = net.connect({ host, port: 9100 }, () => socket.end(command, () => setTimeout(() => (socket.destroy(), resolve()), 500)));
		socket.setTimeout(10000, () => socket.destroy(new Error("The printer did not answer.")));
		socket.on("error", reject);
	});
	console.log(`Logo sent to ${host} (${command.length} bytes). Wait a few seconds while the printer restarts, then switch on "Print the logo stored in this printer" and press Test print.`);
}

if (import.meta.url === pathToFileURL(process.argv[1] || "").href)
	main(process.argv.slice(2)).catch((error) => {
		console.error(error.message);
		process.exit(1);
	});
