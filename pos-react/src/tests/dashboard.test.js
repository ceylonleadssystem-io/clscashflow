import { describe, expect, it } from "vitest";
import { DASHBOARD_SECTIONS, PORTAL_SECTIONS, isDashboardHost, visiblePortalSections } from "../config/portal";
import { invoiceHtml } from "../domain/invoiceDoc";

describe("dashboard", () => {
	it("is the dashboard. host only", () => {
		expect(isDashboardHost({ hostname: "dashboard.ceylonrylabs.io" })).toBe(true);
		expect(isDashboardHost({ hostname: "pos.ceylonrylabs.io" })).toBe(false);
	});
	it("has the six sections in order, and the portal is unchanged", () => {
		expect(DASHBOARD_SECTIONS.map((s) => s.key)).toEqual(["reports", "menu", "billing", "account", "market", "help"]);
		expect(PORTAL_SECTIONS.map((s) => s.key)).toContain("location");
		expect(visiblePortalSections({}, DASHBOARD_SECTIONS)).toHaveLength(6);
	});
	it("prints an invoice with its lines and escapes text", () => {
		const html = invoiceHtml({ number: "INV-1", status: "unpaid", amount: 5500, lines: [{ desc: "POS <Starter>", qty: 1, price: 5500 }] }, "Cafe & Co");
		expect(html).toContain("POS &lt;Starter&gt;");
		expect(html).toContain("Cafe &amp; Co");
		expect(html).toContain("LKR 5,500.00");
	});
});
