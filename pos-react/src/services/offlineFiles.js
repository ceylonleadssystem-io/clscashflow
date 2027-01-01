/**
 * Downloads the files of every POS screen in the background, so a screen that is opened for the first time after an update
 * (when the server no longer has this version's files) or without internet still loads. The service worker keeps them.
 */
const hashedAsset = /\/assets\/[^/]+-[A-Za-z0-9_-]{8}\.(?:js|css)$/;
const WEEK = 7 * 86400000;

/** Every file the page `entry` can ask for: its own, those it loads at once and those it loads later. */
export function filesOf(manifest, entry) {
	const seen = new Set(), files = new Set();
	const visit = (key) => {
		const part = manifest[key];
		if (!part || seen.has(key)) return;
		seen.add(key);
		[part.file, ...(part.css || [])].forEach((f) => files.add(f));
		[...(part.imports || []), ...(part.dynamicImports || [])].forEach(visit);
	};
	visit(entry);
	return [...files];
}

/** `running`: address of the script this page runs. Returns how many files are kept, 0 when the server already has another version. */
export async function keepScreens(running, base = import.meta.env.BASE_URL) {
	const answer = await fetch(base + "asset-manifest.json", { cache: "no-cache" });
	if (!answer.ok) throw new Error("The list of files could not be read (" + answer.status + ").");
	const manifest = await answer.json();
	if (!manifest["index.html"] || !running.endsWith("/" + manifest["index.html"].file)) return 0;
	const files = filesOf(manifest, "index.html");
	// one after the other and with low priority: the till's own requests go first
	for (const file of files) {
		const res = await fetch(base + file, { priority: "low" });
		if (!res.ok) throw new Error(file + " could not be downloaded (" + res.status + ").");
		await res.arrayBuffer();
	}
	// files of older versions go after a week; until then another open window may still need them
	const current = new Set(Object.values(manifest).flatMap((part) => [part.file, ...(part.css || [])]).map((f) => base + f));
	for (const name of await caches.keys()) {
		if (!name.startsWith("ceylonry-pos-react-")) continue;
		const cache = await caches.open(name);
		for (const req of await cache.keys()) {
			const { pathname } = new URL(req.url);
			if (!hashedAsset.test(pathname) || current.has(pathname)) continue;
			const saved = Date.parse((await cache.match(req))?.headers.get("date") || "");
			if (!(Date.now() - saved < WEEK)) await cache.delete(req);
		}
	}
	return files.length;
}
