// Creates the POS plans (product + monthly and yearly price) in OnePay. Safe to repeat: a price whose lookup key exists is skipped.
//   ONEPAY_APP_TOKEN=... node scripts/setup-onepay-plans.mjs      (a test app's token creates test prices; the live app's token, live ones)
import { PLANS } from "../pos-react/src/config/plans.js";

const token = process.env.ONEPAY_APP_TOKEN;
if (!token) throw new Error("Set ONEPAY_APP_TOKEN.");
const call = async (method, path, body, key) => {
	const res = await fetch("https://api.onepay.lk/v4" + path, {
		method,
		headers: { Authorization: token, "Content-Type": "application/json", ...(method === "POST" ? { "Idempotency-Key": key } : {}) },
		body: body && JSON.stringify(body),
	});
	const json = await res.json();
	if (!res.ok) throw new Error(path + ": " + (json.error?.message || res.status));
	return json;
};

for (const plan of PLANS.filter((p) => p.annual)) {
	let product;
	for (const [cycle, label, amount, interval] of [["monthly", "monthly", plan.price, "month"], ["yearly", "yearly", plan.annual, "year"]]) {
		const lookup = `pos_${plan.id}_${cycle}`;
		const found = (await call("GET", "/prices?lookup_keys=" + lookup)).data[0];
		if (found) { product = found.product; console.log("exists ", lookup); continue; }
		const price = await call("POST", "/prices", {
			...(product ? { product } : { product_data: { name: plan.name } }),
			currency: "lkr", unit_amount: amount * 100, recurring: { interval }, nickname: `${plan.name} ${label}`, lookup_key: lookup,
		}, "setup-" + lookup);
		product = price.product;
		console.log("created", lookup, price.id);
	}
}
