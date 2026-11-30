/**
 * Discounts and comps (pure): the reasons a business sets up in Settings > System Options > Discounts and Comps, stored as
 * settings.discounts = { reasons: [{ id, name, percent, approval }], customApproval }. `percent` is "" when staff enter the value on
 * the order; a comp is simply a 100% reason. A discount applies to the whole order and keeps its reason on the sale (used by the reports).
 */
export const MAX_REASON = 40;
export const CUSTOM = "custom";

const hasPercent = (r) => r.percent !== "" && r.percent !== null && r.percent !== undefined;
const toNumber = (v) => (String(v ?? "").trim() === "" ? NaN : Number(String(v).replace(/,/g, "")));

export const discountSetup = (settings = {}) => ({
	reasons: (Array.isArray(settings.discounts?.reasons) ? settings.discounts.reasons : []).filter((r) => r && r.id && String(r.name || "").trim()),
	customApproval: !!settings.discounts?.customApproval,
});

/** Messages for a reason being added or edited ({} when valid). `others` are the other reasons. */
export function reasonErrors({ name, percent = "" }, others = []) {
	const errors = {};
	const clean = String(name || "").trim();
	if (!clean) errors.name = "Enter a name for the reason.";
	else if (clean.length > MAX_REASON) errors.name = `Keep the name to ${MAX_REASON} characters or fewer.`;
	else if ([CUSTOM, ...others.map((r) => r.name.trim().toLowerCase())].includes(clean.toLowerCase())) errors.name = "That name is already used.";
	const p = toNumber(percent);
	if (String(percent ?? "").trim() !== "" && !(p > 0 && p <= 100)) errors.percent = "Enter a percentage above 0 and up to 100, or leave it empty.";
	return errors;
}

/**
 * The discount to put on the order for `choice` (a configured reason, or { id: "custom", name: typed reason, approval }).
 * A reason with a percentage ignores what was typed. Returns { discount, approval } or { error }.
 */
export function buildDiscount(choice, type, value) {
	const reason = String(choice?.name || "").trim().slice(0, MAX_REASON);
	if (!reason) return { error: "Enter a reason for the discount." };
	const fixed = choice.id !== CUSTOM && hasPercent(choice);
	const kind = fixed || type !== "fixed" ? "percent" : "fixed";
	const n = fixed ? Number(choice.percent) : toNumber(value);
	if (!(n > 0) || !Number.isFinite(n) || (kind === "percent" && n > 100)) return { error: "Enter a discount value above 0. Percentage discounts cannot exceed 100%." };
	return { discount: { type: kind, value: n, reason }, approval: !!choice.approval };
}

/** "Staff meal (20%)": the reason, with the percentage when it is one. "" when the discount has no reason. */
export const discountLabel = (discount) => (discount?.reason ? discount.reason + (discount.type === "percent" && +discount.value ? ` (${+discount.value}%)` : "") : "");

/** The parts of a saved discount that travel with an open order. */
export const reasonOf = (discount) => (discount?.reason ? { reason: discount.reason, ...(discount.approvedBy ? { approvedBy: discount.approvedBy } : {}) } : {});
