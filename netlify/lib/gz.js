'use strict';

// Netlify refuses a function request or answer above 6 MB (counted after JSON-escaping), and a busy restaurant's POS document grows past
// that (issue #273). Clients therefore send a big body as { gz: base64 of the gzipped JSON }, and get big answers the same way when their
// request says acceptGz. Everything else stays plain JSON, so older clients keep working. Client side: pos-react/src/services/gzip.js.
const zlib = require('zlib');

const MIN_CHARS = 100000;
const MAX_BYTES = 100 * 1024 * 1024; // a tiny body must not be able to unpack into something that fills the memory

// The event with its body unpacked. Throws on a body that cannot be unpacked.
function openEvent(event) {
  const body = String((event && event.body) || '');
  if (!body.startsWith('{"gz":"')) return event;
  const text = zlib.gunzipSync(Buffer.from(JSON.parse(body).gz, 'base64'), { maxOutputLength: MAX_BYTES }).toString('utf8');
  return Object.assign({}, event, { body: text });
}

function packResponse(res, accepts) {
  if (!accepts || !res || typeof res.body !== 'string' || res.body.length < MIN_CHARS) return res;
  return Object.assign({}, res, { body: JSON.stringify({ gz: zlib.gzipSync(Buffer.from(res.body, 'utf8')).toString('base64') }) });
}

module.exports = { openEvent, packResponse };
