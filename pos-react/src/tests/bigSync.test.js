/**
 * Issue #273: a restaurant's POS document grew past Netlify's 6 MB request limit, so every upload was refused and its sales stayed on the
 * tablet. The real sync code talks to the real appwrite-docs function here, over a stand-in network that refuses what Netlify refuses.
 */
import { createRequire } from "node:module";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { CloudSyncService } from "../services/cloud.service";
import { snapshotToPayload } from "../services/sync/payload";
import { packBody, unpackAnswer } from "../services/gzip";
import { PosStore } from "../db/PosStore";
import { createDatabase } from "../db/database";

vi.mock("appwrite", () => ({
	Client: class { setEndpoint() { return this; } setProject() { return this; } },
	ID: { unique: () => "id" },
	Account: class {
		async get() { return { $id: "uid1", email: "owner@test.lk", name: "Owner", prefs: {} }; }
		async createJWT() { return { jwt: "t" }; }
	},
}));
const { getAppwriteCompat } = await import("../services/appwrite/appwriteCompat");

// ---- the server: the real function on an in-memory Appwrite
const require = createRequire(import.meta.url);
const Module = require("node:module");
const rows = new Map();
const missing = () => Object.assign(new Error("not found"), { code: 404 });
class Databases {
	async getDocument(d, c, id) { if (!rows.has(d + c + id)) throw missing(); return rows.get(d + c + id); }
	async createDocument(d, c, id, data) { rows.set(d + c + id, { $id: id, ...data }); return rows.get(d + c + id); }
	async updateDocument(d, c, id, data) { rows.set(d + c + id, { ...rows.get(d + c + id), ...data }); return rows.get(d + c + id); }
	async deleteDocument(d, c, id) { if (!rows.delete(d + c + id)) throw missing(); }
	async listDocuments() { return { documents: [] }; }
}
const chain = new Proxy(function () {}, { get: () => () => chain });
const sdk = { Client: function () { return chain; }, Account: function () { return { get: async () => ({ $id: "uid1", email: "owner@test.lk", name: "Owner" }) }; }, Users: function () {}, Databases, ID: { unique: () => "id" }, Query: { select: () => ({}), equal: () => ({}), limit: () => ({}) } };
const load = Module._load;
Module._load = function (name, ...rest) { return name === "node-appwrite" ? sdk : load.call(this, name, ...rest); };
process.env.APPWRITE_API_KEY = "k";
const { handler } = require("../../../netlify/functions/appwrite-docs.js");
Module._load = load;

const LIMIT = 6 * 1024 * 1024;
const TICKETS = 14000; // about 8.6 MB as Netlify counts it
const wrapped = (text) => Buffer.byteLength(JSON.stringify(text)); // how Netlify counts: the body as a string inside another JSON
const net = { refused: 0, maxRequest: 0, maxAnswer: 0 };
const network = async (_url, init) => {
	net.maxRequest = Math.max(net.maxRequest, wrapped(init.body));
	if (wrapped(init.body) > LIMIT) return net.refused++, new Response("", { status: 413 });
	const res = await handler({ httpMethod: "POST", headers: { authorization: init.headers.Authorization }, body: init.body });
	net.maxAnswer = Math.max(net.maxAnswer, wrapped(res.body));
	if (wrapped(res.body) > LIMIT) return net.refused++, new Response("", { status: 502 });
	return new Response(res.body, { status: res.statusCode });
};

const ctx = { user: { uid: "uid1" }, profile: { name: "Owner", posBusinessName: "Test Cafe", posEnabled: true }, workspaceUid: "uid1", workspaceUser: { uid: "uid1", email: "owner@test.lk" } };
const ref = () => getAppwriteCompat().firestore().collection("users").doc("uid1").collection("pos").doc("main");
const syncOf = (store) => Object.assign(new CloudSyncService({ clsBackend: getAppwriteCompat() }), { store, ctx, ref: ref(), dbName: "db" + Math.random() });
const noise = (i) => Array.from({ length: 6 }, (_, k) => ((i * 7919 + k * 104729) * 2654435761 % 4294967296).toString(36)).join("");

describe("a business document above Netlify's 6 MB limit", () => {
	let h, sync, second;
	beforeAll(async () => {
		vi.stubGlobal("fetch", network);
		vi.spyOn(console, "log").mockImplementation(() => {});
		h = await createHarness();
		const tea = await addProduct(h);
		await h.store.write((tx) => {
			for (let i = 0; i < TICKETS; i++) tx.put("kitchenTickets", { id: "k" + i, orderNumber: "ORD-" + i, status: "printed", createdAt: "2026-12-01T00:00:00.000Z", note: "\"අඹ\" " + noise(i), lines: Array.from({ length: 6 }, (_, n) => ({ name: "Item " + n, qty: 1, price: 350, modifiers: [] })) });
		});
		for (let i = 0; i < 3; i++) expect((await h.svc.sales.completeSale({ cart: [line(tea, 1)], discount: noDiscount, payment: "Card" })).sale).toBeTruthy();
		sync = syncOf(h.store);
	}, 60000);
	afterAll(async () => {
		sync.syncNow = second.syncNow = async () => {}; // no more pushes
		while (sync.inFlight || second.inFlight) await new Promise((r) => setTimeout(r, 20));
		vi.unstubAllGlobals();
		vi.restoreAllMocks();
	});

	it("was refused as plain JSON", async () => {
		const plain = JSON.stringify({ action: "set", path: "users/uid1/pos", id: "main", data: { payload: snapshotToPayload(await h.store.readSnapshot()) } });
		expect(wrapped(plain)).toBeGreaterThan(LIMIT);
		expect((await network("", { headers: { Authorization: "Bearer t" }, body: plain })).status).toBe(413);
		net.refused = net.maxRequest = 0;
	});
	it("uploads the sales that were waiting on the device, and a second device gets all of them", async () => {
		await sync.syncNow();
		expect(net.refused).toBe(0);
		expect(sync.failures).toBe(0);
		expect(sync.isPending()).toBe(false);
		const other = new PosStore(createDatabase("second-" + Math.random()));
		second = syncOf(other);
		await second.pull();
		const snap = await other.readSnapshot();
		expect(snap.sales.map((s) => s.id).sort()).toEqual(h.data().sales.map((s) => s.id).sort());
		expect(snap.kitchenTickets).toHaveLength(TICKETS);
		expect(snap.kitchenTickets.find((t) => t.id === "k77").note).toBe("\"අඹ\" " + noise(77)); // text survives the trip
		expect(net.refused).toBe(0);
		expect(net.maxRequest).toBeLessThan(LIMIT / 3);
		expect(net.maxAnswer).toBeLessThan(LIMIT / 3);
	}, 60000);
	it("still answers a device on the old version in plain JSON", async () => {
		const r = await handler({ httpMethod: "POST", headers: { authorization: "Bearer t" }, body: JSON.stringify({ action: "get", path: "users/uid1/pos", id: "main" }) });
		expect(JSON.parse(r.body).doc.data.payload.sales).toHaveLength(3);
	});
	it("refuses a compressed body that is damaged, without saving anything", async () => {
		const before = [...rows.values()].map((r) => r.updatedAt).join();
		const r = await handler({ httpMethod: "POST", headers: { authorization: "Bearer t" }, body: '{"gz":"bm90IGd6aXA="}' });
		expect(r.statusCode).toBe(400);
		expect([...rows.values()].map((x) => x.updatedAt).join()).toBe(before);
	});
});

describe("gzip helper", () => {
	const big = { action: "set", text: "ශ්‍රී \"q\" 🍵 ".repeat(20000) };
	it("leaves small bodies readable and round-trips big ones", async () => {
		expect(JSON.parse(await packBody({ action: "stamp" }))).toEqual({ action: "stamp", acceptGz: true });
		expect(await unpackAnswer(JSON.parse(await packBody(big)))).toEqual({ ...big, acceptGz: true });
		expect(await unpackAnswer({ ok: true })).toEqual({ ok: true });
	});
	it("works in a browser without built-in compression", async () => {
		vi.stubGlobal("CompressionStream", undefined);
		vi.stubGlobal("DecompressionStream", undefined);
		const packed = await packBody(big);
		expect(packed.startsWith('{"gz":"')).toBe(true);
		expect(await unpackAnswer(JSON.parse(packed))).toEqual({ ...big, acceptGz: true });
		vi.unstubAllGlobals();
	});
});
