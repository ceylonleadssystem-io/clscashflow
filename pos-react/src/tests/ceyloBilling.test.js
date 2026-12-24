/** Payment reminders live in Ceylo; only an overdue payment (or an account without Ceylo) keeps the bar (issue #271). */
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { runSetupChecks, summarize } from "../domain/ceylo";
import { checksForAi } from "../services/ceyloAi";
import { billingOverdue, billingWarning } from "../services/billing";
import { resolveFeatures } from "../config/features";

let session, off;
vi.mock("../store/SessionProvider", () => ({ useSession: () => session }));
vi.mock("../store/FeatureProvider", () => ({ useFeature: (id) => !off.includes(id) }));
const { CloudBanner } = await import("../components/layout/CloudBanner");

const invoice = { invoiceNumber: "INV-1", invoiceAmount: 10850, invoiceDue: "2026-12-20T00:00:00Z", lockAt: "2026-12-25T00:00:00Z", subscriptionStatus: "active" };
const before = Date.parse("2026-12-17T00:00:00Z"), after = Date.parse("2026-12-21T00:00:00Z");
const billingAt = (p, now) => ({ warning: billingWarning(p, now), overdue: billingOverdue(p, now) });
const check = (billing, features = {}) => runSetupChecks({ billing, features: resolveFeatures(features).enabled }).filter((r) => r.id === "billing");

describe("payment reminder in Ceylo", () => {
	it("is a warning before the due date and a problem after it, with the same text as the bar", () => {
		expect(check(billingAt(invoice, before))[0]).toMatchObject({ status: "warn", text: billingWarning(invoice, before) });
		expect(check(billingAt(invoice, after))[0]).toMatchObject({ status: "problem", text: billingWarning(invoice, after) });
	});
	it("counts as overdue only past the due date, and never for a trial or a test account", () => {
		expect(billingOverdue({ paid: true, nextPaymentDue: "2026-12-20T00:00:00Z" }, before)).toBe(false);
		expect(billingOverdue({ paid: true, nextPaymentDue: "2026-12-20T00:00:00Z" }, Date.parse("2026-12-22T00:00:00Z"))).toBe(true);
		expect(billingOverdue({ paid: false, trialEnd: "2026-12-20T00:00:00Z" }, after)).toBe(false);
		expect(billingOverdue({ paid: true }, after)).toBe(false);
		expect(billingOverdue({ ...invoice, isTestAccount: true }, after)).toBe(false);
	});
	it("is absent with nothing to say or with the banner feature off", () => {
		expect(check({ warning: "" })).toEqual([]);
		expect(check(null)).toEqual([]);
		expect(check(billingAt(invoice, after), { "settings.cloudBanner": false })).toEqual([]);
	});
	it("cannot be ignored, even if its id is in the ignored list", () => {
		const sum = summarize(check(billingAt(invoice, after)), ["billing"]);
		expect(sum.problems).toHaveLength(1);
		expect(sum.ignored).toEqual([]);
	});
	it("does not send the invoice number or amount to the AI", () => {
		expect(JSON.stringify(checksForAi(check(billingAt(invoice, after))))).not.toMatch(/INV-1|10,850/);
	});
});

describe("payment reminder bar", () => {
	const html = () => renderToStaticMarkup(createElement(CloudBanner));
	beforeEach(() => {
		off = [];
		session = { authKind: "appwrite", billing: billingAt(invoice, before) };
	});
	it("is gone before the due date and shown when overdue", () => {
		expect(html()).toBe("");
		session.billing = billingAt(invoice, after);
		expect(html()).toContain("Payment overdue");
	});
	it("still shows every reminder when Ceylo is switched off", () => {
		off = ["settings.ceylo"];
		expect(html()).toContain("INV-1");
	});
});
