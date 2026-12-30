// Setup of the readable tables (safe to repeat; run it again after adding a column to netlify/lib/readable-tables.js).
//
//   APPWRITE_API_KEY=... node scripts/setup-readable-db.mjs
//
// Creates database `pos_readable` with one table per kind of data. No client permissions: only people with access to the Appwrite project
// and the server API key can read it. The API key needs the databases scope. Once the database exists, the scheduled job
// readable-copy-scheduled starts filling it.
import { createRequire } from "node:module";
import { Client, Databases } from "node-appwrite";

const { TABLES } = createRequire(import.meta.url)("../netlify/lib/readable-tables.js");
const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const project = process.env.APPWRITE_PROJECT_ID || "6a947d6e0012c551dfde";
const key = process.env.APPWRITE_API_KEY;
const DB = process.env.APPWRITE_READABLE_DATABASE_ID || "pos_readable";
if (!key) {
	console.error("Set APPWRITE_API_KEY (databases scope) and run again.");
	process.exit(1);
}
const client = new Client().setEndpoint(endpoint).setProject(project).setKey(key);
// A dropped connection is tried again (every step is safe to repeat). Answers from Appwrite carry a code and are not.
const call = client.call.bind(client);
client.call = async (...args) => {
	for (let left = 5; ; left--) {
		try {
			return await call(...args);
		} catch (e) {
			if (e.code || !left) throw e;
			console.log("connection problem, trying again...");
			await new Promise((r) => setTimeout(r, 2000));
		}
	}
};
const db = new Databases(client);

// Appwrite answers 409 when something already exists: treat that as "already done".
const once = async (label, fn) => {
	try {
		await fn();
		console.log("created  ", label);
	} catch (e) {
		if (e.code === 409) console.log("exists   ", label);
		else throw e;
	}
};

await once("database " + DB, () => db.create(DB, "POS Readable Data"));
// `businesses` comes last: the copy job waits for it, so it never writes into tables that are not ready
for (const [id, table] of Object.entries(TABLES).reverse()) {
	const waitFor = async (what, list) => {
		for (let i = 0; i < 60; i++) {
			const items = await list();
			const bad = items.find((x) => x.status === "failed" || x.status === "stuck");
			if (bad) throw new Error(`${id}.${bad.key} could not be created: ${bad.error || bad.status}`);
			if (items.every((x) => x.status === "available")) return;
			await new Promise((r) => setTimeout(r, 1000));
		}
		throw new Error(`${id}: the ${what} are still being created. Run this again in a minute.`);
	};
	await once("table " + id, () => db.createCollection(DB, id, table.name, [], false));
	for (const [column, type] of Object.entries(table.columns))
		await once(`${id}.${column}`, () =>
			type === "number" ? db.createFloatAttribute(DB, id, column, false) : db.createStringAttribute(DB, id, column, type, false),
		);
	await waitFor("columns", async () => (await db.listAttributes(DB, id)).attributes);
	for (const column of ["businessId", "date"]) if (table.columns[column]) await once(`${id} index ${column}`, () => db.createIndex(DB, id, column + "_idx", "key", [column]));
}
console.log("Done.");
