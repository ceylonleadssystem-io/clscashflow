/**
 * Pure cart maths for checkout: modifier handling and validation, adding/editing/merging order lines,
 * quantity changes, discount and service-charge calculation, order totals and equal bill splitting.
 */
import { ORDER_CHANNELS } from "../config/constants";
import { itemSettingsById } from "./menuAdmin";
import { calculateTaxes, rulesOf } from "./taxes";

/** Cart maths and modifier logic (final behaviour of the legacy checkout). */

export const modifierSignature = (selections) =>
	selections
		.map((s) => s.groupId + ":" + s.optionName)
		.sort()
		.join("|");

/**
 * Modifier groups attached to a product, with the per-product
 * required/optional override applied (`product.modifierRules`).
 */
export function productModifiers(product, modifiers) {
	return (product?.modifierIds || [])
		.map((id) => {
			const m = modifiers.find((x) => x.id === id);
			if (!m) return null;
			const override =
				product.modifierRules && Object.prototype.hasOwnProperty.call(product.modifierRules, id)
					? product.modifierRules[id]
					: m.required !== false;
			return { ...m, required: override !== false };
		})
		.filter(Boolean);
}

/** Validates a picker selection; returns the first group with a missing required choice. */
export function missingRequiredGroup(groups, selected) {
	return groups.find((m) => m.required !== false && !selected.some((s) => s.groupId === m.id));
}

export const selectionExtra = (selections) => selections.reduce((sum, s) => sum + (+s.price || 0), 0);

/** What a line's custom add-ons ([{ name, price }], typed in at checkout) add to its unit price. */
export const addonsExtra = (addons) => (addons || []).reduce((sum, a) => sum + (+a.price || 0), 0);

/** Why a custom add-on cannot be saved ("" when it can). */
export function addonError(addon) {
	if (!String(addon.name || "").trim()) return "Enter the add-on name.";
	if (!(Number(addon.price) >= 0)) return "Enter a price of 0 or more.";
	return "";
}

/**
 * Replaces a line's custom add-ons and reprices it (base price + modifiers + add-ons). A line with add-ons gets its own key,
 * so the next tap on the same product starts a plain line instead of adding to this one; with none left it merges back.
 */
export function setLineAddons(cart, key, addons) {
	const line = cart.find((x) => x.key === key);
	if (!line) return cart;
	const clean = addons.map((a) => ({ name: String(a.name).trim().slice(0, 60), price: Math.round((+a.price || 0) * 100) / 100 }));
	const plainKey = line.productId + "|" + modifierSignature(line.modifiers || []);
	const base = (+line.basePrice || 0) + selectionExtra(line.modifiers || []);
	if (!clean.length) {
		const plain = cart.find((x) => x !== line && x.key === plainKey);
		if (plain) return cart.filter((x) => x !== line).map((x) => (x === plain ? { ...x, qty: x.qty + line.qty } : x));
		return cart.map((x) => (x === line ? { ...x, key: plainKey, price: base, addons: [] } : x));
	}
	const ownKey = line.addons?.length ? line.key : plainKey + "#addon-" + Date.now().toString(36);
	return cart.map((x) => (x === line ? { ...x, key: ownKey, price: base + addonsExtra(clean), addons: clean } : x));
}

/**
 * Adds (or edits) a configured line. Returns a new cart array.
 * `lineKey` set => editing an existing line's modifiers (merging duplicates).
 */
export function addConfiguredLine(cart, product, selections, lineKey = "") {
	const extra = selectionExtra(selections);
	const signature = modifierSignature(selections);
	const key = lineKey || product.id + "|" + signature;
	if (!lineKey) {
		const existing = cart.find((x) => x.key === key);
		if (existing) return cart.map((x) => (x === existing ? { ...x, qty: x.qty + 1 } : x));
		return [
			...cart,
			{
				...product,
				productId: product.id,
				key,
				basePrice: +product.price,
				price: +product.price + extra,
				modifiers: selections,
				qty: 1,
			},
		];
	}
	const line = cart.find((x) => x.key === lineKey);
	if (!line) return cart;
	const addons = line.addons || [];
	const duplicate =
		!addons.length && cart.find((x) => x !== line && !(x.addons || []).length && x.productId === product.id && modifierSignature(x.modifiers || []) === signature);
	if (duplicate)
		return cart
			.filter((x) => x !== line)
			.map((x) => (x === duplicate ? { ...x, qty: x.qty + line.qty } : x));
	return cart.map((x) =>
		x === line
			? {
					...x,
					key: addons.length ? line.key : product.id + "|" + signature,
					price: +product.price + extra + addonsExtra(addons),
					basePrice: +product.price,
					modifiers: selections,
				}
			: x,
	);
}

export function changeQty(cart, key, delta) {
	const line = cart.find((x) => x.key === key);
	if (!line) return cart;
	const qty = line.qty + delta;
	if (qty < 1) return cart.filter((x) => x !== line);
	return cart.map((x) => (x === line ? { ...x, qty } : x));
}

// -------------------------------------------------------------- totals ------
const isChargeable = (line) => !line.isDiscount && !line.isServiceCharge;

export const chargeableSubtotal = (cart) =>
	cart.filter(isChargeable).reduce((sum, l) => sum + (+l.price || 0) * (+l.qty || 0), 0);

/**
 * Discount is capped at the subtotal (a total can never go negative) and a percent
 * discount is capped at 100. Percent maths is left unrounded here; rounding happens
 * only when amounts are displayed or split.
 */
export function discountAmount(cart, discount) {
	const subtotal = chargeableSubtotal(cart);
	const value = Math.max(0, +discount?.value || 0);
	return Math.min(
		subtotal,
		discount?.type === "percent" ? (subtotal * Math.min(value, 100)) / 100 : value,
	);
}

/**
 * Whether the service charge starts on for this order, from the location's rules (settings.systemOptions, "serviceCharge"): auto-apply must be on,
 * the order type must be one that gets it, and the items total (before any discount) must be above the minimum when one is set.
 * Without rules it is on whenever the business has it switched on, as before the rules existed.
 */
export function serviceChargeAuto(cart, settings, rules, channel = "") {
	if (!settings?.serviceChargeEnabled) return false;
	if (!rules) return true;
	if (!rules.autoApply) return false;
	if (ORDER_CHANNELS.includes(channel) && !(rules.orderTypes || []).includes(channel)) return false; // only the listed order types are limited; any other order (retail, online) is not
	if (rules.minOn && !(chargeableSubtotal(cart) > (+rules.minTotal || 0))) return false;
	return true;
}

/**
 * Service charge applies to the post-discount subtotal, so discounts reduce it too. `opts`: `rules` (see serviceChargeAuto), `channel` (the order type)
 * and `override` (true = staff switched it on for this order whatever the rules say, false = switched it off, null/undefined = follow the rules).
 * A maximum charge in the rules caps the amount either way.
 */
export function serviceChargeAmount(cart, discount, settings, supported, opts = {}) {
	if (!supported || !settings.serviceChargeEnabled) return 0;
	const on = opts.override === true || opts.override === false ? opts.override : serviceChargeAuto(cart, settings, opts.rules, opts.channel);
	if (!on) return 0;
	const rate = Math.max(0, Math.min(100, +settings.serviceChargeRate || 0));
	const amount = (Math.max(0, chargeableSubtotal(cart) - discountAmount(cart, discount)) * rate) / 100;
	return opts.rules?.maxOn && +opts.rules.maxCharge > 0 ? Math.min(amount, +opts.rules.maxCharge) : amount;
}

/** Totals of the order. `channel` is the order type: it picks a category's takeaway tax. Tax is 0 until taxes are published (Menu Admin, Taxes). */
export function cartTotals(cart, discount, settings, serviceChargeSupported, channel = "", service = {}) {
	const subtotal = chargeableSubtotal(cart);
	const discountValue = discountAmount(cart, discount);
	const serviceAmount = serviceChargeAmount(cart, discount, settings, serviceChargeSupported, { ...service, channel });
	const tax = calculateTaxes({ cart, discount: discountValue, service: serviceAmount, channel, taxes: settings?.taxes, rules: rulesOf(settings), items: itemSettingsById(settings) });
	return {
		count: cart.filter(isChargeable).reduce((a, l) => a + l.qty, 0),
		subtotal,
		discount: discountValue,
		service: serviceAmount,
		tax: tax.amount,
		taxRows: tax.rows,
		total: Math.max(0, subtotal - discountValue + serviceAmount + tax.amount),
	};
}

export const EMPTY_DISCOUNT = { type: "percent", value: 0 };

/**
 * Equal split that puts the rounding remainder on the last share. */
export function equalSplit(total, count) {
	const base = Math.floor((total / count) * 100) / 100;
	return Array.from({ length: count }, (_, i) => ({
		method: i ? "Card" : "Cash",
		amount: i === count - 1 ? +(total - base * (count - 1)).toFixed(2) : base,
		paid: false,
	}));
}

/**
 * Split by item: `assign["<line key>:<unit>"]` is the guest index (0-based) who pays that unit. Each guest's share
 * of the order total (after discount / service charge) is proportional to the items they picked; the rounding
 * remainder goes to the last guest with items. Guests with nothing are dropped. Returns null when nothing is assigned.
 */
export function splitByItems(cart, assign, guests, total) {
	const sums = Array(guests).fill(0);
	for (const l of cart.filter(isChargeable))
		for (let u = 0; u < l.qty; u++) sums[Math.min(guests - 1, Math.max(0, assign[l.key + ":" + u] ?? 0))] += +l.price || 0;
	const sub = sums.reduce((a, b) => a + b, 0);
	if (!sub) return null;
	const shares = sums.map((s) => Math.floor(((total * s) / sub) * 100) / 100);
	const last = sums.map((s) => s > 0).lastIndexOf(true);
	shares[last] = +(total - shares.reduce((a, v, i) => (i === last ? a : a + v), 0)).toFixed(2);
	return shares.map((amount, i) => ({ amount, i })).filter((x) => sums[x.i] > 0).map((x, n) => ({ method: n ? "Card" : "Cash", amount: x.amount, paid: false }));
}
