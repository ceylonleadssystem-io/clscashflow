/**
 * Big requests to and answers from the Netlify functions travel gzipped, as { gz: base64 }: Netlify refuses anything above 6 MB, which a
 * busy restaurant's POS document passes within weeks (issue #273). Server side: netlify/lib/gz.js.
 */
const MIN_CHARS = 100000; // smaller bodies stay plain JSON

const through = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
// fflate (loaded only when needed) covers tablets whose browser has no compression built in, e.g. iPads before iOS 16.4
const gzip = async (bytes) => (typeof CompressionStream === "function" ? through(bytes, new CompressionStream("gzip")) : (await import("fflate")).gzipSync(bytes));
const gunzip = async (bytes) => (typeof DecompressionStream === "function" ? through(bytes, new DecompressionStream("gzip")) : (await import("fflate")).gunzipSync(bytes));

function toBase64(bytes) {
	let text = "";
	for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
	return btoa(text);
}

/** The JSON text to send for `body`; asks for a gzipped answer when that one is big. */
export async function packBody(body) {
	const json = JSON.stringify({ ...body, acceptGz: true });
	if (json.length < MIN_CHARS) return json;
	return JSON.stringify({ gz: toBase64(await gzip(new TextEncoder().encode(json))) });
}

/** The answer itself, unpacked when the server sent it gzipped. */
export async function unpackAnswer(json) {
	if (typeof json?.gz !== "string") return json;
	const bytes = Uint8Array.from(atob(json.gz), (c) => c.charCodeAt(0));
	return JSON.parse(new TextDecoder().decode(await gunzip(bytes)));
}
