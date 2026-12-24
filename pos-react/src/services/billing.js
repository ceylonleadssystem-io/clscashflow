/**
 * Subscription and trial rules: builds the access profile, decides whether access is allowed, checks POS
 * entitlement, and produces the trial/payment-due warning text.
 */
import { PLANS } from "../config/plans";

const DAY = 86400000;
const PAID_STATUSES = ["active", "manual-paid", "payment-submitted", "receipt-submitted"];

export function posAccessProfile(profile, user) {
	return {
		uid: user.uid,
		email: user.email || "",
		name: profile.name || "",
		bizName: profile.posBusinessName || profile.bizName || "",
		plan: "pos",
		currentPlan: "pos",
		planMonthlyPrice: PLANS[0].price, // POS Starter (config/plans.js)
		planPrice: PLANS[0].annual,
		billingCycle: profile.posBillingCycle || "monthly",
		trialStart: profile.posTrialStart || profile.trialStart,
		trialEnd: profile.posTrialEnd || profile.trialEnd,
		paid: profile.posPaid === true,
		subscriptionStatus: profile.posSubscriptionStatus || "trial",
		accountPaused: profile.posAccountPaused === true,
		isTestAccount: isTestAccount(profile),
		paymentRequestToken: profile.posPaymentRequestToken || "",
		lastPaymentSlipAt: profile.posLastPaymentSlipAt || "",
		nextPaymentDue: profile.posNextPaymentDue || "",
		subscriptionCurrentPeriodEnd: profile.posNextPaymentDue || "",
		// from the oldest unpaid invoice (see netlify/lib/billing-cycle.js): the POS warns from its creation and deactivates at lockAt
		invoiceNumber: profile.posBillingInvoice || "",
		invoiceAmount: Number(profile.posBillingAmount) || 0,
		invoiceDue: profile.posBillingDueAt || "",
		lockAt: profile.posBillingLockAt || "",
	};
}

/** An account an administrator marked Test (a demo account): it is never asked for payment. */
const isTestAccount = (p) => p?.posIsTestAccount === true || String(p?.posAccountStatus || "").toLowerCase() === "test";

export function accessAllowed(p, now = Date.now()) {
	const status = String(p.subscriptionStatus || "").toLowerCase();
	const paid = p.paid === true || PAID_STATUSES.includes(status);
	const trialEnd = Date.parse(p.trialEnd || "");
	const paymentDue = Date.parse(p.nextPaymentDue || "");
	if (p.accountPaused === true || status === "paused") return false;
	if (p.isTestAccount === true) return true;
	const lockAt = Date.parse(p.lockAt || "");
	if (lockAt) return now < lockAt; // an unpaid invoice decides: five days after it was due, the POS deactivates
	if (!paid) return !trialEnd || now < trialEnd;
	return !paymentDue || now <= paymentDue + DAY;
}

export function profileHasPosAccess(profile) {
	const product = String(profile.product || "").toLowerCase();
	return (
		profile.posEnabled === true ||
		profile.plan === "pos" ||
		profile.currentPlan === "pos" ||
		profile.posPlan === "pos" ||
		product === "pos" ||
		product.includes("pos")
	);
}

/** The payment is past its due date: the reminder then also stays as a bar on every screen, because the POS locks days later. */
export function billingOverdue(p, now = Date.now()) {
	if (p.isTestAccount === true) return false;
	const dueAt = Date.parse(p.invoiceDue || "");
	if (p.invoiceNumber && dueAt) return now >= dueAt;
	const paid = p.paid === true || ["active", "manual-paid"].includes(String(p.subscriptionStatus || "").toLowerCase()); // as in billingWarning
	return paid && Math.ceil((Date.parse(p.nextPaymentDue || "") - now) / DAY) < 0;
}

/** Billing reminder text (trial / payment due), shown in Ceylo and, when overdue, in the bar above the content. */
export function billingWarning(p, now = Date.now()) {
	if (p.isTestAccount === true) return "";
	const dueAt = Date.parse(p.invoiceDue || "");
	if (p.invoiceNumber && dueAt) {
		const amount = "LKR " + p.invoiceAmount.toLocaleString("en-US");
		const date = (v) => new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
		const lock = date(Date.parse(p.lockAt) || dueAt);
		if (now < dueAt) return "Invoice " + p.invoiceNumber + " (" + amount + ") is due on " + date(dueAt) + ". Pay it in Billing & Payments at dashboard.ceylonrylabs.io.";
		return "Payment overdue: " + amount + " was due on " + date(dueAt) + ". The POS will be deactivated on " + lock + " unless it is paid. Pay in Billing & Payments at dashboard.ceylonrylabs.io.";
	}
	const paid = p.paid === true || ["active", "manual-paid"].includes(String(p.subscriptionStatus || "").toLowerCase());
	const due = Date.parse(paid ? p.nextPaymentDue : p.trialEnd);
	if (!due) return "";
	const days = Math.ceil((due - now) / DAY);
	if (!paid && days >= 0 && days <= 7)
		return "Trial ends in " + days + " day" + (days === 1 ? "" : "s") + ". Billing is available in Settings.";
	if (paid && days > 0 && days <= 7)
		return "Payment due in " + days + " day" + (days === 1 ? "" : "s") + ". Review Billing in Settings.";
	if (paid && days === 0) return "Payment is due today.";
	if (paid && days < 0) return "Payment is overdue. Contact accounts after payment so an administrator can confirm it.";
	return "";
}
