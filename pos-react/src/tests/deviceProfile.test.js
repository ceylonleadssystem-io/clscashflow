import { beforeEach, describe, expect, it } from "vitest";
import { createHarness } from "./harness";
import { deviceProfile, lookalikes, rekeyDevice, sameProfile, seenText } from "../domain/deviceProfile";
import { devicesOf, printersOf, receiptPrinterId } from "../domain/devices";

const WIN = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";
const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
const PIXEL = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36";
const prof = (userAgent, maxTouchPoints, w, h) => deviceProfile({ userAgent, maxTouchPoints }, { width: w, height: h });

describe("deviceProfile", () => {
	it("tells device type, OS, browser and screen apart", () => {
		expect(prof(WIN, 0, 1080, 1920)).toMatchObject({ type: "desktop", os: "Windows", browser: "Chrome", screen: "1920x1080", label: "Windows desktop · Chrome" });
		expect(prof(IPAD, 5, 820, 1180)).toMatchObject({ type: "tablet", os: "iPadOS", browser: "Safari" });
		expect(prof(PIXEL, 5, 412, 915)).toMatchObject({ type: "phone", os: "Android" });
		expect(prof(IPAD, 0, 1440, 900)).toMatchObject({ type: "desktop", os: "macOS" });
	});
	it("matches the same unit only, most recently seen first", () => {
		const a = prof(WIN, 0, 1920, 1080);
		expect(sameProfile(a, { ...a })).toBe(true);
		expect(sameProfile(a, { ...a, os: "macOS" })).toBe(false);
		expect(sameProfile(a, null)).toBe(false);
		const list = [{ id: "x", profile: a, lastSeen: 1 }, { id: "y", profile: a, lastSeen: 9 }, { id: "z", profile: { ...a, screen: "1366x768" } }, { id: "me", profile: a }];
		expect(lookalikes(list, a, "me").map((d) => d.id)).toEqual(["y", "x"]);
	});
	it("says when a device was seen", () => {
		expect(seenText(0)).toBe("not seen yet");
		expect(seenText(1000, 1000 + 30000)).toBe("just now");
		expect(seenText(0 + 1, 1 + 12 * 60000)).toBe("12 min ago");
		expect(seenText(1, 1 + 3 * 3600000)).toBe("3 h ago");
		expect(seenText(1, 1 + 2 * 86400000)).toBe("2 days ago");
	});
	it("moves an entry's name, letter and printers onto another id", () => {
		const settings = {
			posDevices: [{ id: "old", name: "Front", series: "B", lastSeen: 5 }, { id: "new", name: "Register 2", series: "C" }],
			devicePrinters: [{ id: receiptPrinterId("old"), deviceId: "old", role: "receipt", connection: { kind: "system" } }, { id: "k1", deviceId: "old", role: "kitchen", stationId: "s", backupPrinterId: receiptPrinterId("old") }, { id: "n1", deviceId: "new", role: "kitchen", stationId: "s" }],
			labelPrinters: { old: { kind: "wifi", host: "10.0.0.5" } },
		};
		const patch = rekeyDevice(settings, "old", "new");
		expect(patch.posDevices).toMatchObject([{ id: "new", name: "Front", series: "B", lastSeen: 5 }]);
		expect(patch.devicePrinters.map((p) => [p.id, p.deviceId])).toEqual([[receiptPrinterId("new"), "new"], ["k1", "new"]]);
		expect(patch.devicePrinters[1].backupPrinterId).toBe(receiptPrinterId("new"));
		expect(patch.labelPrinters).toEqual({ new: { kind: "wifi", host: "10.0.0.5" } });
		expect(rekeyDevice(settings, "nope", "new")).toBeNull();
	});
});

describe("Device Manager: one entry per unit", () => {
	let h;
	const here = prof(WIN, 0, 1920, 1080);
	beforeEach(async () => (h = await createHarness()));
	const listed = (o) => ({ id: "old", name: "Front till", kind: "register", series: "", profile: here, lastSeen: 1, ...o });

	it("stores this unit's profile and last seen time, refreshing only when due", async () => {
		await h.svc.settings.registerDevice(here);
		const [d] = devicesOf(h.data().settings);
		expect(d).toMatchObject({ id: "dev1", name: "Register 1", profile: { label: "Windows desktop · Chrome" } });
		expect(d.lastSeen).toBeGreaterThan(0);
		const seen = d.lastSeen;
		expect(await h.svc.settings.registerDevice(here)).toBe(false);
		expect(devicesOf(h.data().settings)[0].lastSeen).toBe(seen); // fresh: not written again
		await h.svc.settings.patchSettings({ posDevices: [{ ...d, lastSeen: 1 }] });
		await h.svc.settings.registerDevice(here);
		expect(devicesOf(h.data().settings)[0].lastSeen).toBeGreaterThan(1);
	});
	it("reuses the entry of a unit it recognises when the owner says yes, without a second Register", async () => {
		await h.svc.settings.patchSettings({ posDevices: [listed({})], devicePrinters: [{ id: receiptPrinterId("old"), deviceId: "old", role: "receipt", connection: { kind: "system" } }] });
		h.answers.confirm = true;
		expect(await h.svc.settings.registerDevice(here)).toBe(true);
		expect(devicesOf(h.data().settings).map((d) => [d.id, d.name])).toEqual([["dev1", "Front till"]]);
		expect(printersOf(h.data().settings, "dev1")[0].connection.kind).toBe("system");
		expect(h.data().locationAudit.some((a) => a.action === "device-reclaimed")).toBe(true);
	});
	it("adds a new device when the owner says it is not the same one, or nothing looks alike", async () => {
		await h.svc.settings.patchSettings({ posDevices: [listed({})] });
		h.answers.confirm = false;
		await h.svc.settings.registerDevice(here);
		expect(devicesOf(h.data().settings).map((d) => d.name)).toEqual(["Front till", "Register 2"]);
		await h.svc.settings.patchSettings({ posDevices: [listed({ profile: { ...here, os: "macOS" } })] });
		h.answers.confirm = true; // would say yes, but nothing is offered
		await h.svc.settings.registerDevice(here);
		expect(devicesOf(h.data().settings).map((d) => d.id)).toEqual(["old", "dev1"]);
	});
	it("merges two entries, keeping the older one's setup on this browser's id, and never merges away the device in use", async () => {
		await h.svc.settings.patchSettings({ posDevices: [listed({ series: "B" }), { id: "dev1", name: "Register 2", series: "C" }] });
		h.answers.confirm = false;
		expect(await h.svc.settings.mergeDevices("old", "dev1")).toBe(false);
		h.answers.confirm = true;
		expect(await h.svc.settings.mergeDevices("dev1", "old")).toBeUndefined(); // dev1 is the unit in use
		expect(await h.svc.settings.mergeDevices("old", "dev1")).toBe(true);
		expect(devicesOf(h.data().settings)).toMatchObject([{ id: "dev1", name: "Front till", series: "B" }]);
	});
});
