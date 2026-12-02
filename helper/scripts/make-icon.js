// Draws the tray icon (a printer) as a black-on-clear template image: node scripts/make-icon.js
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

const crcTable = Array.from({ length: 256 }, (_, n) => {
	let c = n;
	for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
	return c >>> 0;
});
const crc = (buf) => (Array.from(buf).reduce((c, b) => crcTable[(c ^ b) & 255] ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
const chunk = (type, data) => {
	const body = Buffer.concat([Buffer.from(type), data]);
	const out = Buffer.alloc(body.length + 8);
	out.writeUInt32BE(data.length, 0);
	body.copy(out, 4);
	out.writeUInt32BE(crc(body), body.length + 4);
	return out;
};
const png = (size, rects) => {
	const rows = [];
	for (let y = 0; y < size; y++) {
		const row = Buffer.alloc(1 + size * 4);
		for (let x = 0; x < size; x++) {
			const on = rects.some(([x0, y0, x1, y1]) => x >= x0 && x < x1 && y >= y0 && y < y1);
			row.set([0, 0, 0, on ? 255 : 0], 1 + x * 4);
		}
		rows.push(row);
	}
	const head = Buffer.alloc(13);
	head.writeUInt32BE(size, 0);
	head.writeUInt32BE(size, 4);
	head.set([8, 6, 0, 0, 0], 8);
	return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
};
// a 22 x 22 printer: paper in, body, paper out
const printer = [[6, 2, 16, 8], [3, 8, 19, 16], [6, 14, 16, 20]];
const draw = (size) => png(size, printer.map((r) => r.map((n) => (n * size) / 22)));
fs.writeFileSync(path.join(__dirname, "..", "assets", "trayTemplate.png"), draw(22));
fs.writeFileSync(path.join(__dirname, "..", "assets", "trayTemplate@2x.png"), draw(44));
console.log("wrote assets/trayTemplate.png and @2x");
