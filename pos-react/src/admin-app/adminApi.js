/**
 * Admin portal network layer: adminApi() calls the admin Netlify function with the administrator's token
 * (or the local dev back end), and emailInvoice() sends an invoice through the SMTP function.
 */
import { env } from "../config/env";
import { adminSession } from "./adminSession";
import { localAdminApi } from "./localAdmin";
import { adminFeedback, READ_ACTIONS, successText } from "./adminFeedback";
import { packBody, unpackAnswer } from "../services/gzip";
import { createLogger } from "../utils/logger";

const log = createLogger("admin");

/**
 * Calls the admin Netlify function with the signed-in administrator's Appwrite JWT. A request that changes something shows the
 * loading bar while it runs and a success message when it finishes (see adminFeedback).
 */
export async function adminApi(body, url) {
	const changes = !!body && !READ_ACTIONS.has(body.action);
	if (changes) adminFeedback.begin();
	try {
		const result = await sendAdminRequest(body, url);
		if (changes) adminFeedback.success(successText(body));
		return result;
	} finally {
		if (changes) adminFeedback.end();
	}
}

async function sendAdminRequest(body, url) {
	if (env.authProvider === "local") return localAdminApi(body);
	const session = adminSession.get();
	if (!session) throw Object.assign(new Error("Your administrator session has expired. Please sign in again."), { status: 401 });
	const token = session.token;
	const res = await fetch((url || env.adminFunctionUrl) + (body ? "" : "?fresh=" + Date.now()), {
		method: body ? "POST" : "GET",
		cache: "no-store",
		headers: { Authorization: "Bearer " + token, ...(body ? { "Content-Type": "application/json" } : {}) },
		body: body ? (body.action === "get" ? await packBody(body) : JSON.stringify(body)) : undefined, // "get" answers with the whole business document
	});
	const json = await res.json().then(unpackAnswer).catch(() => ({}));
	if (!res.ok || !json.ok) {
		const err = Object.assign(new Error(json.error || "Request failed (" + res.status + ")."), { status: res.status });
		log.error("admin request failed", err, { action: body?.action || "list", accountId: body?.userId, status: res.status });
		throw err;
	}
	// Single choke point for admin actions (account lookup, plan/billing/access changes): log ids only, never payloads.
	if (body) log.info("admin action", { action: body.action, accountId: body.userId });
	return json;
}

/** Sends an invoice through the existing SMTP function. */
export async function emailInvoice({ to, invoice, clientName, businessName }) {
	if (env.authProvider === "local") {
		console.info("[dev] invoice e-mail skipped in local mode", to, invoice.number);
		return true;
	}
	const res = await fetch(env.sendInvoiceUrl, {
		method: "POST",
		headers: { "Content-Type": "application/json", Authorization: "Bearer " + (adminSession.get()?.token || "") },
		body: JSON.stringify({
			to,
			bizName: "Ceylonry Labs",
			bizEmail: "accounts@ceylonrylabs.io",
			clientName: clientName || businessName || "Customer",
			invNum: invoice.number,
			cur: "LKR",
			lines: invoice.lines,
			sub: invoice.amount,
			amount: invoice.amount,
			date: new Date(invoice.createdAtUtc || Date.now()).toLocaleDateString("en-GB"),
			due: invoice.dueDate ? new Date(invoice.dueDate).toLocaleDateString("en-GB") : "",
			notes: invoice.note || "Ceylonry POS subscription. Thank you for your business.",
			accent: "#ff4d0a",
		}),
	});
	const out = await res.json().catch(() => ({}));
	if (!res.ok || out.ok === false) throw new Error(out.error || "Email failed (" + res.status + ").");
	return true;
}
