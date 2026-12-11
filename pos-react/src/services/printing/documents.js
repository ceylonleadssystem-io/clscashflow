/**
 * Printable documents as pure functions: the 80 mm receipt HTML, the kitchen order ticket (no prices),
 * the WhatsApp receipt text and the 48-column ESC/POS receipt text.
 */
import { DEFAULT_BUSINESS_NAME, DEFAULT_RECEIPT_FOOTER } from "../../config/constants";
import { esc, money } from "../../domain/format";
import { modifierLabel, receiptName, shownModifiers } from "../../domain/menuAdmin";
import { discountLabel } from "../../domain/discounts";
import { receiptDate } from "../../domain/sales";

/**
 * Printable documents (80 mm receipt, kitchen ticket, WhatsApp text).
 * Pure functions of (sale, context) so they can be unit tested and reused by
 * the print drivers (window print, iframe print, ESC/POS).
 */

export function receiptSocialLines(settings) {
	const social = settings.receiptSocials || {};
	const labels = { instagram: "Instagram", facebook: "Facebook", tiktok: "TikTok", website: "Web" };
	return ["instagram", "facebook", "tiktok", "website"]
		.filter((key) => String(social[key] || "").trim())
		.map((key) => labels[key] + ": " + String(social[key]).trim());
}

const RECEIPT_CSS =
	"@page{size:80mm auto;margin:4mm}*{box-sizing:border-box}body{width:72mm;margin:0;color:#000}.rc{font:9.4px/1.45 'Courier New',Courier,monospace;padding:0 1ch}.ln{white-space:pre;min-height:1.45em}.ln.center{text-align:center}.logo{display:block;width:34mm;height:34mm;max-width:34mm;max-height:34mm;object-fit:contain;margin:0 auto 6px}.social-qr{display:block;width:42mm;height:42mm;object-fit:contain;margin:8px auto 4px}";

/** Final receipt HTML: the same lines as the thermal receipt (see receiptLayout), in a monospace 80 mm page. */
export function receiptHtml(sale, { settings = {}, location = null, autoPrint = true } = {}) {
	const { main, powered } = receiptLayout(sale, { settings, location });
	const line = (seg) => `<div class="ln ${seg.align}">${esc(seg.text)}</div>`;
	const logo = settings.logo ? `<img class="logo" src="${esc(settings.logo)}" alt="Business logo">` : "";
	const qr = settings.receiptSocialQr ? `<img class="social-qr" src="${esc(settings.receiptSocialQr)}" alt="Social QR code">` : "";
	return `<!doctype html><html><head><title>${esc(sale.receipt)}</title><style>${RECEIPT_CSS}</style></head><body>${logo}<div class="rc">${main
		.map(line)
		.join("")}${qr}${powered.map(line).join("")}</div>${autoPrint ? "<script>onload=()=>print()</script>" : ""}</body></html>`;
}

const KOT_CSS = "@page{size:80mm auto;margin:4mm}body{font:14px Arial;width:72mm;margin:0;color:#000}h1{text-align:center;margin:0;font-size:25px}.station{text-align:center;font-size:18px;font-weight:bold;margin-top:4px}.reference{text-align:center;font-size:26px;font-weight:bold;border:3px solid #000;padding:7px;margin:8px 0}.meta{text-align:center;border-bottom:2px dashed #000;padding:7px 0;line-height:1.55}.item{font-size:18px;padding:10px 0;border-bottom:1px dashed #000}.item span{display:block;font-size:14px;margin:4px 0 0 12px}.foot{text-align:center;margin-top:12px;font-weight:bold}.kot+.kot{break-before:page;page-break-before:always}";
const prepLines = (order) => (order.lines || []).filter((l) => !l.isDiscount && !l.isServiceCharge);

function kotBody(order, { settings = {}, customerName = "Walk-in Customer", station = "" } = {}) {
	const lines = prepLines(order)
		.map(
			(l) =>
				`<div class="item"><b>${l.qty} × ${esc(l.name)}</b>${shownModifiers(l)
					.map((m) => `<span>• ${esc(modifierLabel(m))}</span>`)
					.join("")}</div>`,
		)
		.join("");
	const reference = order.orderReference || order.reference ? `<div class="reference">${esc(order.orderReference || order.reference)}</div>` : "";
	return `<div class="kot"><h1>KITCHEN ORDER</h1>${station ? `<div class="station">${esc(station)}</div>` : ""}${order.orderChannel ? `<div class="station">${esc(order.orderChannel)}</div>` : ""}${reference}<div class="meta"><b>${esc(
		order.receipt || order.orderNumber,
	)}</b><br><strong>Customer:</strong> ${esc(customerName)}<br>${new Date(order.createdAt || order.openedAt || Date.now()).toLocaleString()}</div>${
		lines || '<div class="item">No preparation items</div>'
	}<div class="foot">Route: ${esc(station || settings.kotPrinter || "Kitchen")}</div></div>`;
}

/** Kitchen order ticket (no prices, quantities + modifiers only). */
export function kotHtml(order, { settings = {}, customerName = "Walk-in Customer", autoPrint = true, station = "" } = {}) {
	return `<!doctype html><html><head><title>KOT ${esc(order.receipt || order.orderNumber)}</title><style>${KOT_CSS}</style></head><body>${kotBody(order, { settings, customerName, station })}${autoPrint ? "<script>onload=()=>print()</script>" : ""}</body></html>`;
}

/** Several kitchen tickets (one per station) in one print job, each on its own page. */
export function kotTicketsHtml(tickets, { settings = {} } = {}) {
	return `<!doctype html><html><head><title>KOT ${esc(tickets[0]?.orderNumber || "")}</title><style>${KOT_CSS}</style></head><body>${tickets
		.map((t) => kotBody(t, { settings, station: t.station }))
		.join("")}<script>onload=()=>print()</script></body></html>`;
}

/** Kitchen ticket as ESC/POS bytes for an 80 mm USB printer: big header and items, modifiers indented, then a cut. */
export function kotEscPos(ticket) {
	const enc = new TextEncoder();
	const text = (v) => [...enc.encode(String(v))];
	const big = (on) => [29, 33, on ? 17 : 0]; // GS ! double width and height
	const align = (a) => [27, 97, a === "center" ? 1 : 0];
	const out = [27, 64, ...align("center"), ...big(true), ...text("KITCHEN ORDER"), 10];
	if (ticket.station) out.push(...text(ticket.station), 10);
	if (ticket.orderChannel) out.push(...text(ticket.orderChannel), 10);
	out.push(...big(false));
	if (ticket.reference) out.push(...big(true), ...text(ticket.reference), 10, ...big(false));
	out.push(...text(ticket.orderNumber || ""), 10, ...text(new Date(ticket.createdAt || Date.now()).toLocaleString()), 10, ...text("-".repeat(48)), 10, ...align("left"));
	const lines = prepLines(ticket);
	for (const l of lines) {
		out.push(27, 69, 1, ...big(true), ...text(`${l.qty} x ${l.name}`.slice(0, 24)), 10, ...big(false), 27, 69, 0);
		for (const m of shownModifiers(l)) out.push(...text(`   - ${modifierLabel(m)}`.slice(0, 48)), 10);
	}
	if (!lines.length) out.push(...text("No preparation items"), 10);
	out.push(...text("-".repeat(48)), 10, 10, 10, 10, 29, 86, 66, 0); // feed + partial cut
	return new Uint8Array(out);
}

/** WhatsApp receipt text. */
export function receiptMessage(sale, { settings = {}, customer = null } = {}) {
	const lines = (sale.lines || [])
		.map(
			(l) =>
				`${l.qty} x ${receiptName(settings, l)}${shownModifiers(l).length ? " (" + shownModifiers(l).map((m) => m.optionName).join(", ") + ")" : ""} — ${money(l.price * l.qty)}`,
		)
		.join("\n");
	const address = settings.address ? "\n" + settings.address : "";
	return `${settings.business || DEFAULT_BUSINESS_NAME}${address}\nReceipt: ${sale.receipt}\nCustomer: ${customer?.name || "Walk-in Customer"}\n\n${lines}\n\nTotal: ${money(sale.total)}\nPayment: ${sale.payment}\n${settings.receiptFooter || DEFAULT_RECEIPT_FOOTER}`;
}

// ---- 48 column ESC/POS text ------------------------------------------------
const padRight = (v, w) => {
	v = String(v == null ? "" : v);
	return v.length > w ? v.slice(0, w) : v + " ".repeat(w - v.length);
};
const padLeft = (v, w) => {
	v = String(v == null ? "" : v);
	return v.length > w ? v.slice(0, w) : " ".repeat(w - v.length) + v;
};

/** 46 columns of text: with the one-column gap each side added when printing, that fills the 48-column paper. */
const RECEIPT_WIDTH = 46;

/** Word-wraps `text` into lines of at most `width` characters (long words are cut). */
function wrapLine(text, width) {
	const out = [];
	for (const raw of String(text ?? "").split("\n")) {
		let cur = "";
		for (const word of raw.split(/\s+/).filter(Boolean)) {
			const w = word.length > width ? word.slice(0, width) : word;
			if (!cur) cur = w;
			else if ((cur + " " + w).length <= width) cur += " " + w;
			else {
				out.push(cur);
				cur = w;
			}
		}
		out.push(cur);
	}
	return out;
}

/** Like wrapLine, but a paragraph that needs several lines is split into lines of similar length (no lone last word). */
function wrapBalanced(text, width) {
	return String(text ?? "")
		.split("\n")
		.flatMap((para) => {
			const len = para.trim().length;
			const lines = Math.max(1, Math.ceil(len / width));
			return lines === 1 ? wrapLine(para, width) : wrapLine(para, Math.min(width, Math.ceil(len / lines) + 4));
		});
}

/**
 * The receipt as aligned 48-column lines, shared by the thermal (ESC/POS) printout and the HTML receipt so both look the
 * same: business, location, rule, receipt number and date, items, then gross total, discount with its reason, total and
 * payment, then footer and socials (centred). The
 * QR code goes between `main` and `powered`; "Powered by Ceylonry POS" is always the last line.
 * Returns { main, powered }, each a list of { align: "left" | "center", text }.
 */
export function receiptLayout(sale, { settings = {}, location = null } = {}) {
	const width = RECEIPT_WIDTH;
	const rule = "-".repeat(width);
	const left = (text) => ({ align: "left", text });
	const center = (text) => ({ align: "center", text });
	const main = [];
	main.push(left(settings.business || DEFAULT_BUSINESS_NAME));
	if (location) main.push(left(location.name));
	if (location && location.address) main.push(left(location.address));
	else if (settings.address) main.push(left(settings.address));
	main.push(left(rule));
	// an invoice is the bill handed to the client before payment: no payment lines, the customer named
	main.push(left((sale.invoice ? "INVOICE " : "") + (sale.receipt || "RECEIPT") + "  " + receiptDate(sale)));
	if (sale.invoice && sale.customerName) main.push(left("Customer: " + sale.customerName));
	main.push(left(rule));
	const discounts = (sale.lines || []).filter((l) => l.isDiscount); // shown with the totals, not among the items
	const sold = (sale.lines || []).filter((l) => !l.isDiscount);
	sold.forEach((line) => {
		const [first, ...rest] = wrapLine(line.code === "TAX" ? line.name : line.qty + " x " + receiptName(settings, line), 29); // a tax is a charge, not an item
		main.push(left(padRight(first, 30) + padLeft(money(line.price * line.qty).replace("LKR ", ""), 16)));
		rest.forEach((r) => main.push(left("  " + r)));
		if (line.description) wrapLine(line.description, width - 2).forEach((r) => main.push(left("  " + r)));
		shownModifiers(line).forEach((m) => main.push(left("  " + modifierLabel(m))));
	});
	main.push(left(rule));
	const amountRow = (label, value) => main.push(left(padRight(label, 26) + padLeft(money(value), 20)));
	amountRow("Gross total", sold.reduce((sum, l) => sum + l.price * l.qty, 0));
	discounts.forEach((line) => {
		amountRow(receiptName(settings, line), line.price * line.qty);
		const reason = line.code === "DISC" ? discountLabel(sale.discount) : ""; // why the order was discounted
		if (reason) wrapLine("Reason: " + reason, width - 2).forEach((r) => main.push(left("  " + r)));
	});
	amountRow("TOTAL", sale.total);
	if (sale.invoice) main.push(left("Payment due"));
	const parts = sale.invoice ? [] : Array.isArray(sale.payments) ? sale.payments.filter((p) => +p.amount > 0) : [];
	if (parts.length)
		// a split bill: each payment with its type and amount
		parts.forEach((p) => {
			const [first, ...rest] = wrapLine("Paid by " + (p.method || "Other"), 25);
			amountRow(first, p.amount);
			rest.forEach((r) => main.push(left("  " + r)));
		});
	else if (!sale.invoice) main.push(left("Paid by " + (sale.payment || "Cash")));
	// a split bill with no cash share has no cash to report, whatever the checkout recorded
	if (!sale.invoice && sale.cashTendered != null && (!parts.length || parts.some((p) => p.method === "Cash"))) {
		main.push(left(padRight("Cash received", 26) + padLeft(money(sale.cashTendered), 20)));
		main.push(left(padRight("Change", 26) + padLeft(money(sale.changeGiven || 0), 20)));
	}
	main.push(left(rule));
	wrapBalanced((location && location.receiptFooter) || settings.receiptFooter || DEFAULT_RECEIPT_FOOTER, width).forEach((l) => main.push(center(l)));
	receiptSocialLines(settings).forEach((l) => wrapLine(l, width).forEach((x) => main.push(center(x))));
	return { main, powered: [center("Powered by Ceylonry POS")] };
}

/** Receipt-style (80 mm) End of Day report built from domain/endOfDay.js's report: totals, payments, items, refunds, voids, registers, hours, open orders and a low-stock count. */
export function eodReceiptHtml(report, { settings = {}, autoPrint = true } = {}) {
	const width = RECEIPT_WIDTH;
	const rule = "-".repeat(width);
	const out = [];
	const add = (text, align = "left") => out.push({ align, text });
	const row = (a, b) => add(padRight(a, width - 16).slice(0, width - 16) + padLeft(b, 16));
	add(report.business || settings.business || DEFAULT_BUSINESS_NAME, "center");
	add("END OF DAY REPORT", "center");
	wrapLine(report.subtitle, width).forEach((l) => add(l, "center"));
	add(rule);
	report.kpis.forEach((k) => row(k.label, String(k.value).replace("LKR ", "")));
	const has = (title) => report.sections.some((x) => x.title === title); // a part switched off in System Options is not in the report
	const rowsOf = (title) => report.sections.find((x) => x.title === title)?.rows || [];
	const section = (heading, title, map) => {
		if (!has(title)) return;
		const lines = rowsOf(title).flatMap(map);
		add(rule);
		add(heading.toUpperCase());
		lines.length ? lines.forEach(([a, b]) => (b === undefined ? wrapLine(a, width).forEach((l) => add(l)) : row(a, b))) : add("None");
	};
	const plain = (r) => [[`${r[0]} ${r[1]}`, String(r[r.length - 1]).replace("LKR ", "")]];
	const lkr = (v) => String(v).replace("LKR ", "");
	section("Payments", "Sales by Payment Type", (r) => [[r[0], lkr(r[1])]]);
	section("Items sold", "Sales by Item", (r) => {
		const name = wrapLine(r[0], width - 2);
		return [...name.slice(0, -1).map((l) => [l]), [`${name[name.length - 1]}  x${r[1]}`, lkr(r[2])]];
	});
	section("Modifiers", "Sales by Modifier", (r) => [[`${r[1]} x${r[2]}`, lkr(r[3])]]);
	section("Refunds", "Refunds", plain);
	section("Voids and cleared carts", "Voids and Cleared Carts", plain);
	section("Cash registers", "Cash Register Reconciliation", (r) => [[`${r[0]} ${r[1]}`], ["  Expected", lkr(r[2])], ["  Actual", lkr(r[3])], ["  Variance", lkr(r[4])]]);
	section("Staff hours", "Staff Hours", (r) => [[r[0], r[1] + " h"]]);
	section("Open orders not paid", "Open Orders Not Yet Paid", (r) => [[`${r[0]} ${r[1]}`, r[2] + " items"]]);
	section("Stock moved today", "Stock Movements Today", (r) => [[r[0], `+${r[1]} -${r[2]}`]]);
	const stock = report.sections.find((x) => x.title === "Current Stock")?.note;
	if (stock) {
		add(rule);
		add("STOCK");
		wrapLine(stock, width).forEach((l) => add(l));
	}
	add(rule);
	add("Printed " + new Date().toLocaleString(), "center");
	add("Powered by Ceylonry POS", "center");
	const html = out.map((seg) => `<div class="ln ${seg.align}">${esc(seg.text)}</div>`).join("");
	return `<!doctype html><html><head><title>${esc(report.title)}</title><style>${RECEIPT_CSS}</style></head><body><div class="rc">${html}</div>${autoPrint ? "<script>onload=()=>print()</script>" : ""}</body></html>`;
}

/** Plain-text version of receiptLayout (no QR, no alignment). */
export function receiptText(sale, ctx = {}) {
	const { main, powered } = receiptLayout(sale, ctx);
	return [...main, ...powered].map((l) => l.text).join("\n") + "\n\n\n";
}
