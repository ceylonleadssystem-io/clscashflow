/** Calls the card payment function (netlify/functions/onepay-billing.js) as the signed-in business. */
import { env } from "../config/env";

/** Returns the function's answer; an error answer carries `ok: false` and a message. */
export async function onepayCall(auth, body) {
	const user = auth && auth.currentUser;
	if (!user) return { ok: false, message: "Sign in to the business account first." };
	try {
		const res = await fetch(env.onepayUrl, {
			method: "POST",
			cache: "no-store",
			headers: { Authorization: "Bearer " + (await user.getIdToken()), "Content-Type": "application/json" },
			body: JSON.stringify({ ...body, returnTo: location.origin + location.pathname }),
		});
		const json = await res.json().catch(() => ({}));
		return { ...json, ok: res.ok && json.ok !== false, message: json.error || json.message || (res.ok ? "" : "Card payments could not be reached (" + res.status + ").") };
	} catch (e) {
		return { ok: false, message: "No connection: " + (e.message || "try again when you are online.") };
	}
}
