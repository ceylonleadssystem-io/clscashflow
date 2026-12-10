import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { findApprover } from "../domain/salesLog";
import { isOwnerRole } from "../config/roles";

let type = "ogf";
vi.mock("../store/DataProvider", () => ({ useData: () => ({ settings: { businessType: type }, locations: [], users: [] }) }));
vi.mock("../store/PosProvider", () => ({ usePos: () => ({ svc: {} }) }));
vi.mock("../store/SessionProvider", () => ({ useSession: () => ({ auth: null, authKind: "local", syncNow: null }) }));
vi.mock("../store/UiProvider", () => ({ useUi: () => ({}) }));
const { SalesPushPage } = await import("../views/settings/SalesPushPage");

describe("Sales push page owner PIN", () => {
	it("an OGF business sees the locked page with the sensitive-data note, not the settings", () => {
		const html = renderToString(createElement(SalesPushPage));
		expect(html).toContain("Owner PIN required");
		expect(html).toContain("sensitive information");
		expect(html).not.toContain("Save settings");
		expect(html).not.toContain("Client secret");
	});
	it("another business type is unchanged (it only gets the 'only for OGF' message)", () => {
		type = "retail";
		const html = renderToString(createElement(SalesPushPage));
		expect(html).toContain("Only for Restaurant (OGF)");
		expect(html).not.toContain("Owner PIN");
	});
	it("the settings (shown once unlocked) include the date-range re-sync", async () => {
		type = "ogf";
		const { readFileSync } = await import("node:fs");
		const src = readFileSync(new URL("../views/settings/SalesPushPage.jsx", import.meta.url), "utf8");
		expect(src).toContain('id="op-resend"');
		expect(src).toContain('action: "resendRange"');
	});
	it("only an active owner or admin PIN unlocks", () => {
		const users = [{ id: 1, role: "owner", pin: "1234" }, { id: 2, role: "cashier", pin: "9999" }, { id: 3, role: "owner", pin: "5555", active: false }];
		const ok = (pin) => !!findApprover(users, pin, (u) => isOwnerRole(u.role));
		expect(ok("1234")).toBe(true);
		expect(ok("9999")).toBe(false);
		expect(ok("5555")).toBe(false);
		expect(ok("")).toBe(false);
	});
});
