/**
 * Sales push (Restaurant (OGF) only): the settings the page edits and what is checked before they are saved. The server (netlify/lib/ogf-push.js)
 * cleans the same settings again before it uses them, so these checks are for the person typing, not for safety.
 */
export const PAYMENT_ROWS = [
	["Cash", "CASH"],
	["Card", "CARD"],
	["Bank Transfer", "CARD"],
	["Online Payment", "CARD"],
	["Gift Card", "CARD"],
	["3rd Party", "CARD"],
];

export const INTERVALS = [15, 30, 60, 120, 240, 720];

// BREWLABS' POS ID, and who at OGF approved sending half of its sales. Every other business names its own agreement
const BREWLABS_ID = "CCB1-PS-26-00000033";
const BREWLABS_AGREEMENT = "Approved by Sam (OGF)";

/** The form with BREWLABS' approver filled in when it sends half and nothing was typed. */
const withApprover = (f) =>
	Number(f.sendShare) === 50 && !String(f.agreementRef || "").trim() && f.registers.some((r) => [r.posInterfaceCode, r.clientId].some((v) => String(v || "").trim() === BREWLABS_ID))
		? { ...f, agreementRef: BREWLABS_AGREEMENT }
		: f;

/** The form with the share chosen. */
export const withShare = (f, share) => withApprover({ ...f, sendShare: share });

export const blankForm = () => ({
	enabled: false,
	environment: "test",
	testBaseUrl: "",
	liveBaseUrl: "",
	propertyCode: "",
	tokenPath: "/connect/token",
	importPath: "/api/possale/importpossaleswithitems",
	intervalMinutes: 15,
	sendFrom: "",
	sendTo: "",
	salesCurrency: "LKR",
	itemAmountBasis: "before-tax",
	itemAmountsAfterDiscount: false,
	noOfItems: "quantity",
	refundType: "Refund",
	sendShare: 100,
	agreementRef: "",
	paymentMap: {},
	registers: [],
});

/** The saved settings with every missing value filled in. */
export const formFrom = (saved) => {
	const s = saved && typeof saved === "object" ? saved : {};
	const b = blankForm();
	return withApprover({
		...b,
		...Object.fromEntries(Object.keys(b).filter((k) => s[k] !== undefined && s[k] !== null).map((k) => [k, s[k]])),
		paymentMap: { ...(s.paymentMap || {}) },
		registers: Array.isArray(s.registers) ? s.registers.map((r) => ({ id: "", name: "", locationId: "", deviceId: "", posInterfaceCode: "", clientId: "", ...r })) : [],
	});
};

export const newRegister = (n = 1) => ({ id: "reg" + Date.now().toString(36) + n, name: "", locationId: "", deviceId: "", posInterfaceCode: "", clientId: "" });

// OGF's live server: a business must never be pointed at it while testing
const PRODUCTION = /(^|\/\/)mims\.imonitor\.center/i;
const https = (v) => /^https:\/\/[^\s/]+\.[^\s/]+/i.test(String(v || "").trim());

/** What is wrong with a register being saved ("" = fine). The secret is only required the first time. */
export function registerProblem(r, hasSecret, secret) {
	if (!r.posInterfaceCode.trim()) return "Enter the POS interface code.";
	if (!r.clientId.trim()) return "Enter the client ID.";
	if (!hasSecret && !String(secret || "").trim()) return "Enter the client secret.";
	return "";
}

/** What is wrong with the settings (a list of sentences; empty = ready to switch on). */
export function formProblems(f) {
	const out = [];
	if (!f.propertyCode.trim()) out.push("Enter the property code OGF gave you.");
	const url = f.environment === "live" ? f.liveBaseUrl : f.testBaseUrl;
	if (Number(f.sendShare) === 50 && !String(withApprover(f).agreementRef || "").trim()) out.push("Name the agreement with OGF (date and who confirmed it) before sending only half of the sales.");
	if (f.sendFrom && f.sendTo && f.sendTo < f.sendFrom) out.push("The last day to send is before the first day.");
	if (!url.trim()) out.push("Enter the " + f.environment + " server address.");
	else if (f.environment === "test" && PRODUCTION.test(url)) out.push("That is OGF's production address. Use the UAT address for testing.");
	else if (!https(url)) out.push("The " + f.environment + " server address must start with https://.");
	if (!f.registers.length) out.push("Add a register with its POS interface code and login.");
	return out;
}
