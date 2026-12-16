/** A printable page for one POS invoice (the browser's Print dialog saves it as a PDF). */
import { esc, money } from "./format";

export function invoiceHtml(inv, business = "") {
	const rows = (inv.lines || []).map((l) => `<tr><td>${esc(l.desc)}</td><td class="r">${esc(l.qty)}</td><td class="r">${esc(money(l.price))}</td><td class="r">${esc(money(l.total ?? l.qty * l.price))}</td></tr>`).join("");
	const day = (v) => (v ? esc(new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })) : "");
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${esc(inv.number)}</title><style>
body{font:14px/1.5 system-ui,sans-serif;max-width:720px;margin:32px auto;padding:0 16px;color:#1f1a14}
h1{font-size:22px;margin:0}table{width:100%;border-collapse:collapse;margin:18px 0}th,td{padding:8px;border-bottom:1px solid #ddd;text-align:left}.r{text-align:right}
.total{font-size:18px;font-weight:700;text-align:right}.muted{color:#6b6258}.tag{display:inline-block;padding:2px 10px;border:1px solid #1f1a14;border-radius:99px;font-size:12px;text-transform:uppercase}
</style></head><body>
<h1>Invoice ${esc(inv.number)}</h1>
<p class="muted">Ceylonry POS · ${esc(business)}<br>Issued ${day(inv.createdAtUtc)}${inv.dueDate ? " · Due " + day(inv.dueDate) : ""}${inv.paidAtUtc ? " · Paid " + day(inv.paidAtUtc) : ""}</p>
<p><span class="tag">${esc(inv.status)}</span></p>
<table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Total</th></tr></thead><tbody>${rows}</tbody></table>
<p class="total">Total ${esc(money(inv.amount))}</p>
${inv.note ? `<p class="muted">${esc(inv.note)}</p>` : ""}
</body></html>`;
}

/** Opens the invoice in a new tab, ready to print or save as a PDF. */
export function openInvoice(inv, business) {
	const url = URL.createObjectURL(new Blob([invoiceHtml(inv, business)], { type: "text/html" }));
	const w = window.open(url, "_blank");
	if (w) w.addEventListener("load", () => w.print());
	setTimeout(() => URL.revokeObjectURL(url), 60000);
	return !!w;
}
