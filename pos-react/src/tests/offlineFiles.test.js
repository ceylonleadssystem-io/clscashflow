import { afterEach, expect, it, vi } from "vitest";
import { keepScreens } from "../services/offlineFiles";

const manifest = {
	"index.html": { file: "assets/main-aaaaaaaa.js", css: ["assets/main-bbbbbbbb.css"], imports: ["_shared"], dynamicImports: ["Reports", "Tables"] },
	_shared: { file: "assets/shared-cccccccc.js" },
	Reports: { file: "assets/Reports-dddddddd.js", css: ["assets/Reports-eeeeeeee.css"], imports: ["index.html", "_shared"], dynamicImports: ["pdf"] },
	Tables: { file: "assets/Tables-ffffffff.js", imports: ["index.html"] },
	pdf: { file: "assets/pdf-gggggggg.js" },
	"admin.html": { file: "assets/admin-hhhhhhhh.js" },
};
const base = "/posv2/", running = "https://pos.test/posv2/assets/main-aaaaaaaa.js";

/** A device with `stored` files ({ name: days old }) and a server that has `manifest`, without the files in `missing`. */
function device(stored = {}, missing = []) {
	const asked = [];
	const kept = new Map(Object.entries(stored).map(([file, days]) => ["https://pos.test/posv2/" + file, new Response("", { headers: { date: new Date(Date.now() - days * 86400000).toUTCString() } })]));
	vi.stubGlobal("fetch", async (url) => {
		const file = url.slice(base.length);
		if (file === "asset-manifest.json") return Response.json(manifest);
		asked.push(file);
		return new Response("x", { status: missing.includes(file) ? 404 : 200 });
	});
	vi.stubGlobal("caches", { keys: async () => ["ceylonry-pos-react-v2"], open: async () => ({ keys: async () => [...kept.keys()].map((url) => ({ url })), match: async (r) => kept.get(r.url), delete: async (r) => kept.delete(r.url) }) });
	return { asked, left: () => [...kept.keys()].map((u) => u.split("/posv2/")[1]) };
}
afterEach(() => vi.unstubAllGlobals());

it("downloads every file the POS can open later, each once, and not the administrator's page", async () => {
	const { asked } = device();
	expect(await keepScreens(running, base)).toBe(7);
	expect(asked.sort()).toEqual(["Reports-dddddddd.js", "Reports-eeeeeeee.css", "Tables-ffffffff.js", "main-aaaaaaaa.js", "main-bbbbbbbb.css", "pdf-gggggggg.js", "shared-cccccccc.js"].map((f) => "assets/" + f));
});

it("leaves everything alone when the server already has another version, or a file is missing", async () => {
	const other = device({ "assets/Old-zzzzzzzz.js": 30 });
	expect(await keepScreens("https://pos.test/posv2/assets/main-99999999.js", base)).toBe(0);
	expect([other.asked, other.left()]).toEqual([[], ["assets/Old-zzzzzzzz.js"]]);
	const broken = device({ "assets/Old-zzzzzzzz.js": 30 }, ["assets/Tables-ffffffff.js"]);
	await expect(keepScreens(running, base)).rejects.toThrow(/Tables/);
	expect(broken.left()).toEqual(["assets/Old-zzzzzzzz.js"]);
});

it("removes files of older versions after a week, nothing else", async () => {
	const { left } = device({ "assets/Old-zzzzzzzz.js": 8, "assets/Recent-yyyyyyyy.js": 2, "assets/Reports-dddddddd.js": 40, "assets/admin-hhhhhhhh.js": 40, "index.html": 40, "assets/icons/ceylonry-192.png": 40 });
	await keepScreens(running, base);
	expect(left()).toEqual(["assets/Recent-yyyyyyyy.js", "assets/Reports-dddddddd.js", "assets/admin-hhhhhhhh.js", "index.html", "assets/icons/ceylonry-192.png"]);
});
