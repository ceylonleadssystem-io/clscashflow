/**
 * Ask Ceylo: sends a question, the last few chat turns and Ceylo's check results (titles and plain sentences only) to the
 * `ceylo-ask` Netlify function, which answers with Claude (or the business's own AI key). Never sends PINs or customer data;
 * the business's own key goes only to `ceylo-ai-key`, which stores it encrypted and never returns it.
 */
import { isAppwrite } from "../config/env";

const URL = "/.netlify/functions/ceylo-ask";

/** Only what the answer needs from each check. The payment reminder goes without its invoice number and amount. */
export const checksForAi = (results, ignored = []) => results.filter((r) => r.status !== "skip").map(({ id, area, title, status, text }) => ({ area, title, status: ignored.includes(id) ? "ignored by the business" : status, text: id === "billing" ? "The details are shown to managers in Ceylo." : text }));

async function post(url, body, fallback) {
	if (!isAppwrite()) throw new Error("Ceylo AI needs the cloud version of the POS.");
	if (!navigator.onLine) throw new Error("You're offline. Try again once the connection is back.");
	const { getAppwriteCompat } = await import("./appwrite/appwriteCompat");
	const user = getAppwriteCompat().auth().currentUser;
	if (!user) throw new Error("Please sign in again.");
	const res = await fetch(url, {
		method: "POST",
		headers: { "Content-Type": "application/json", Authorization: "Bearer " + (await user.getIdToken()) },
		body: JSON.stringify(body),
	});
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.ok === false) throw new Error(json.error || fallback);
	return json;
}

export const askCeylo = async ({ question, history, checks, role, view, locationId }) => (await post(URL, { question, history, checks, role, view, locationId }, "Ceylo could not answer right now.")).answer;

/** Each location's own AI key: `status` (all locations), `save` ({ locationId, provider, key, model }) or `remove` ({ locationId }). Keys are never returned. */
export const aiKey = (action, fields = {}) => post("/.netlify/functions/ceylo-ai-key", { action, ...fields }, "Could not update the AI key right now.");
