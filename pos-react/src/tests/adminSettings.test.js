/** Plan, price and feature switches come from the administrator: two devices with the real device database and sync, talking to the real appwrite-docs function. */
import { createRequire } from "node:module";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { addProduct, createHarness, line, noDiscount } from "./harness";
import { CloudSyncService } from "../services/cloud.service";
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
const require = createRequire(import.meta.url);
const lib = require("../../../netlify/lib/appwrite.js");
const { handler } = require("../../../netlify/functions/appwrite-docs.js");
const { refuseChanges } = require("../../../netlify/lib/closed.js");

let doc = null, stamp = 0, saves = 0;
const copy = (x) => JSON.parse(JSON.stringify(x));
const isMain = (path, id) => path === "users/uid1/pos" && id === "main";
const memory = {
	get: async (path, id) => (isMain(path, id) && doc ? { id, data: copy(doc), stamp: "s" + stamp } : null),
	head: async (path, id) => ({ exists: isMain(path, id) && !!doc, stamp: "s" + stamp, ownerUid: "uid1" }),
	list: async () => [],
	stamps: async () => new Map(),
	save: async (path, id, data) => void (refuseChanges("POST"), isMain(path, id) && ((doc = copy(data)), stamp++, saves++)),
	remove: async () => {},
	accounts: { userOf: async () => ({ id: "uid1", email: "owner@test.lk", name: "Owner" }) },
};
const ctx = { user: { uid: "uid1" }, profile: { name: "Owner", posBusinessName: "Test Cafe", posEnabled: true }, workspaceUid: "uid1", workspaceUser: { uid: "uid1", email: "owner@test.lk" } };
const syncOf = (store) => Object.assign(new CloudSyncService({ clsBackend: getAppwriteCompat() }), { store, ctx, ref: getAppwriteCompat().firestore().collection("users").doc("uid1").collection("pos").doc("main"), dbName: "db" + Math.random() });
const settle = async (sync) => { await sync.syncNow(); for (let i = 0; i < 100 && (sync.inFlight || sync.again || sync.isPending()); i++) await new Promise((r) => setTimeout(r, 50)); };
const settingsOf = async (store) => (await store.readSnapshot()).settings;

let first, second, other, tea;
beforeAll(async () => {
	vi.stubGlobal("fetch", async (_url, init) => { const r = await handler({ httpMethod: "POST", headers: { authorization: init.headers.Authorization }, body: init.body }); return new Response(r.body, { status: r.statusCode }); });
	vi.spyOn(console, "log").mockImplementation(() => {});
	lib.useStore(memory);
	first = await createHarness();
	tea = await addProduct(first);
	first.sync = syncOf(first.store);
	other = new PosStore(createDatabase("second-" + Math.random()));
	second = syncOf(other);
});
afterAll(() => {
	lib.useStore(null);
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
});

it("keeps the administrator's plan while sales and ordinary settings go both ways", async () => {
	const plan = { tier: "growth", exceptionAmount: 9000 }, features = { "view.tables": true };
	const byAdmin = (values) => { for (const [k, v] of Object.entries(values)) ((doc.payload.settings[k] = v), (doc.payload.syncMeta.settings[k] = new Date().toISOString())); stamp++; };
	const sell = async () => expect((await first.svc.sales.completeSale({ cart: [line(tea, 1)], discount: noDiscount, payment: "Card" })).sale).toBeTruthy();
	await sell();
	await settle(first.sync);
	byAdmin({ plan, features });
	await second.pull();
	expect(await settingsOf(other)).toMatchObject({ plan, features });

	// the second device holds other values, with the time of a clock that runs ahead, and changes an ordinary setting
	vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 3 * 86400000 });
	await other.write((tx) => { tx.setSetting("plan", { tier: "starter" }); tx.setSetting("features", {}); tx.setSetting("invoiceExtras", { enabled: false }); tx.setSetting("receiptFooter", "From device 2"); });
	vi.useRealTimers();
	await settle(second);
	expect(second.failures).toBe(0);
	expect(second.isPending()).toBe(false);
	expect(doc.payload.settings).toMatchObject({ plan, features, receiptFooter: "From device 2" });
	expect(doc.payload.settings.invoiceExtras).toBeUndefined();

	// the first device goes on selling; both end up with everything and with the stored plan
	await sell();
	await settle(first.sync);
	await second.pull();
	for (const store of [first.store, other]) {
		const snap = await store.readSnapshot();
		expect(snap.settings).toMatchObject({ plan, features, receiptFooter: "From device 2" });
		expect(snap.sales).toHaveLength(2);
	}
	expect(first.sync.failures + second.failures).toBe(0);

	// a later change by the administrator still reaches both devices, and no device has to send twice
	byAdmin({ plan: { tier: "pro" } });
	for (const sync of [first.sync, second]) { await sync.pull(); await settle(sync); await sync.pull(); }
	expect([(await settingsOf(first.store)).plan, (await settingsOf(other)).plan, doc.payload.settings.plan]).toEqual(Array(3).fill({ tier: "pro" }));
	const before = saves;
	await settle(first.sync);
	await settle(second);
	expect(saves - before).toBeLessThanOrEqual(2);
}, 30000);

it("keeps selling while the site is closed for the move, says so, and sends the sale afterwards", async () => {
	const statuses = [];
	first.sync.onStatus = (s) => statuses.push(s);
	const cloudSales = () => doc.payload.sales.length;
	await settle(first.sync);
	const before = cloudSales();
	vi.stubEnv("SITE_CLOSED", "on");
	try {
		expect((await first.svc.sales.completeSale({ cart: [line(tea, 1)], discount: noDiscount, payment: "Card" })).sale).toBeTruthy();
		first.sync.markPending();
		await first.sync.syncNow();
		expect(statuses.at(-1)).toMatchObject({ state: "offline", message: expect.stringContaining("keep selling") });
		expect(first.sync.isPending()).toBe(true);
		expect(cloudSales()).toBe(before);
		await second.pull(); // reading goes on
		expect(second.failures).toBe(0);
	} finally {
		vi.unstubAllEnvs();
	}
	await first.sync.retry();
	await settle(first.sync);
	expect(cloudSales()).toBe(before + 1);
	expect(first.sync.isPending()).toBe(false);
});
