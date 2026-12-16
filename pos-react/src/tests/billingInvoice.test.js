import { describe, expect, it } from "vitest";
import { accessAllowed, billingWarning, posAccessProfile } from "../services/billing";

const DAY = 86400000;
const user = { uid: "u1", email: "a@b.c" };
const base = (extra) => posAccessProfile({ posPaid: true, posSubscriptionStatus: "active", posNextPaymentDue: "2027-01-10T00:00:00+05:30", ...extra }, user);
const NOW = Date.parse("2027-01-12T05:00:00Z");

describe("invoice warning and lock", () => {
	it("warns from the day the invoice exists, before it is due", () => {
		const p = base({ posBillingInvoice: "INV-1", posBillingAmount: 5500, posBillingDueAt: "2027-01-09T18:30:00.000Z", posBillingLockAt: "2027-01-14T18:30:00.000Z" });
		const text = billingWarning(p, Date.parse("2027-01-06T05:00:00Z"));
		expect(text).toContain("INV-1");
		expect(text).toContain("LKR 5,500");
		expect(text).toContain("is due on");
	});
	it("says the POS will be deactivated once the invoice is overdue, and stays open until the lock date", () => {
		const p = base({ posBillingInvoice: "INV-1", posBillingAmount: 5500, posBillingDueAt: "2027-01-09T18:30:00.000Z", posBillingLockAt: "2027-01-14T18:30:00.000Z" });
		expect(billingWarning(p, NOW)).toContain("will be deactivated on 15 January 2027");
		expect(accessAllowed(p, NOW)).toBe(true); // 12 Jan: inside the 5 days
		expect(accessAllowed(p, Date.parse("2027-01-14T18:29:00Z"))).toBe(true);
		expect(accessAllowed(p, Date.parse("2027-01-14T18:31:00Z"))).toBe(false); // from 15 Jan, 00:00 in Sri Lanka
	});
	it("keeps the earlier rules for an account with no invoice", () => {
		expect(accessAllowed(base({}), Date.parse("2027-01-10T12:00:00Z"))).toBe(true); // paid, due date plus one day of grace
		expect(accessAllowed(base({}), Date.parse("2027-01-12T05:00:00Z"))).toBe(false);
	});
	it("a test account is never locked", () => {
		expect(accessAllowed(base({ posAccountStatus: "test", posBillingLockAt: "2020-01-01T00:00:00Z" }), NOW)).toBe(true);
	});
	it("an administrator's disable still wins", () => {
		expect(accessAllowed(base({ posAccountPaused: true, posBillingLockAt: new Date(NOW + 9 * DAY).toISOString() }), NOW)).toBe(false);
	});
});
