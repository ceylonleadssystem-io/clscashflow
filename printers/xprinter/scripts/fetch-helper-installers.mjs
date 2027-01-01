// Netlify build step: copies the Ceylonry Print Helper installers from the GitHub release the build workflow publishes
// (.github/workflows/build-helper.yml) into downloads/print-helper/, so the site serves them itself at /downloads/print-helper/.
// The files are never committed (downloads/ is ignored). A failed download only warns: the site still deploys, and the links
// start working at the next deploy once the release exists.
// A private repository needs REPO_READ_TOKEN (Netlify > Environment variables, /etc/ceylonry/deploy.env on the server): a GitHub token that
// can only read this repository. Its files then come through the GitHub API, because the plain links answer 404.
import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export const RELEASE = "https://github.com/ceylonleadssystem-io/clscashflow/releases/download/helper-latest/";
export const FILES = ["Ceylonry-Print-Helper-win-x64.exe", "Ceylonry-Print-Helper-mac-arm64.dmg", "Ceylonry-Print-Helper-mac-x64.dmg"];

const API = "https://api.github.com/repos/ceylonleadssystem-io/clscashflow/releases/tags/helper-latest";

/** name -> { url, headers } to download it with. */
async function sources() {
	const token = (process.env.REPO_READ_TOKEN || "").trim();
	if (!token) return (name) => ({ url: RELEASE + name, headers: {} });
	const auth = { Authorization: `Bearer ${token}` };
	const res = await fetch(API, { headers: { ...auth, Accept: "application/vnd.github+json" } });
	if (!res.ok) throw new Error(`GitHub refused REPO_READ_TOKEN or has no release, HTTP ${res.status}`);
	const { assets } = await res.json();
	return (name) => ({ url: assets.find((a) => a.name === name)?.url, headers: { ...auth, Accept: "application/octet-stream" } });
}

async function fetchOne(name, dir, source) {
	const target = `${dir}/${name}`;
	const { url, headers } = (await source)(name);
	if (!url) throw new Error("not in the release");
	const res = await fetch(url, { headers, redirect: "follow" });
	if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
	const part = target + ".part"; // written aside, so a stopped download never leaves a broken installer
	await pipeline(Readable.fromWeb(res.body), createWriteStream(part));
	await rename(part, target);
	return (await stat(target)).size;
}

export async function main(dir = "downloads/print-helper") {
	await mkdir(dir, { recursive: true });
	const source = sources();
	source.catch(() => {}); // reported per file below
	let ok = 0;
	for (const name of FILES) {
		try {
			const size = await fetchOne(name, dir, source);
			console.log(`helper installer ${name}: ${(size / 1048576).toFixed(1)} MB`);
			ok++;
		} catch (error) {
			await rm(`${dir}/${name}.part`, { force: true });
			console.warn(`helper installer ${name} not copied (${error.message}); its download link will 404 until a later deploy`);
		}
	}
	return ok;
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
