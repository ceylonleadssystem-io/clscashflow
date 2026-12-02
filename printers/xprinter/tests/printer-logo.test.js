'use strict';
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const load = () => import(pathToFileURL(path.join(__dirname, '..', 'scripts', 'load-printer-logo.mjs')).href);

// a tiny grey PNG: 12 x 10, white with a black 8 x 8 square
function png() {
  const rows = [];
  for (let y = 0; y < 10; y++) rows.push(Buffer.from([0, ...Array.from({ length: 12 }, (_, x) => (x >= 2 && x < 10 && y >= 1 && y < 9 ? 0 : 255))]));
  const chunk = (kind, body) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length, 0); head.write(kind, 4); return Buffer.concat([head, body, Buffer.alloc(4)]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(12, 0); ihdr.writeUInt32BE(10, 4); ihdr[8] = 8;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.concat(rows))), chunk('IEND', Buffer.alloc(0))]);
}

test('printer logo: cuts the margins and builds the store command column by column', async () => {
  const { readPng, storeLogoCommand } = await load();
  const picture = readPng(png());
  assert.deepStrictEqual([picture.width, picture.height, picture.dark(0, 0), picture.dark(5, 5)], [12, 10, false, true]);
  const command = storeLogoCommand(picture, 16);
  assert.deepStrictEqual([...command.subarray(0, 7)], [28, 113, 1, 2, 0, 2, 0]); // 16 x 16 dots
  assert.deepStrictEqual([...command.subarray(7)], Array(32).fill(255)); // the square, doubled in size, is solid
});

test('printer logo: refuses a file that is not a usable picture', async () => {
  const { readPng, storeLogoCommand } = await load();
  assert.throws(() => readPng(Buffer.from('not a png at all')), /not a PNG/);
  assert.throws(() => storeLogoCommand({ width: 4, height: 4, dark: () => false }), /nothing dark/);
});
