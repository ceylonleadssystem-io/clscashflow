/** A printable page for one POS invoice (the browser's Print dialog saves it as a PDF). */
import { esc, money } from "./format";

const SELLER = "Ceylonry Life Care";
const BANK = [["Account name", "Ceylonry Life Care"], ["Bank", "Commercial Bank"], ["Account number", "1001069904"], ["Branch", "City Office"]];
const STATUS = { paid: "Paid", void: "Void", waived: "Waived" };

const CSS = `
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{margin:0;background:#f4f1ec;font:14px/1.5 -apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:#1f1a14;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.sheet{position:relative;max-width:780px;margin:24px auto;background:#fff;padding:44px 48px 36px;border-top:6px solid #f47c20;box-shadow:0 2px 18px rgba(0,0,0,.08);overflow:hidden}
.head{display:flex;justify-content:space-between;align-items:flex-start;gap:20px;flex-wrap:wrap}
.logo{height:64px;width:auto;mix-blend-mode:multiply}
.title{text-align:right}.title h1{margin:0;font-size:30px;letter-spacing:.12em;color:#1f1a14;font-weight:800}
.title .no{color:#6b6258;font-size:13px;margin-top:2px}
.tag{display:inline-block;margin-top:8px;padding:3px 12px;border-radius:99px;font-size:11px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;background:#fdeee0;color:#b4580b}
.tag.paid{background:#e3f4e8;color:#1b6e3a}.tag.void{background:#eee;color:#666}
.parties{display:grid;grid-template-columns:1fr 1fr;gap:24px;margin:30px 0 22px}
.k{font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#8a7f73;margin-bottom:4px}
.parties b{font-size:15px}.muted{color:#6b6258}
.meta{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:1px;background:#e8e2d9;border:1px solid #e8e2d9;border-radius:8px;overflow:hidden;margin-bottom:22px}
.meta div{background:#faf8f5;padding:10px 14px}.meta b{display:block;font-size:14px;margin-top:2px}
table{width:100%;border-collapse:collapse}
th{background:#1f1a14;color:#fff;font-size:11px;letter-spacing:.08em;text-transform:uppercase;text-align:left;padding:10px 12px}
td{padding:12px;border-bottom:1px solid #eee7dd;vertical-align:top}
.r{text-align:right;white-space:nowrap}
.sum{margin:14px 0 0 auto;width:min(320px,100%)}
.sum div{display:flex;justify-content:space-between;padding:6px 12px}
.sum .grand{margin-top:6px;background:#fdeee0;border-radius:8px;font-size:18px;font-weight:800;padding:12px}
.pay{margin-top:30px;display:grid;grid-template-columns:1fr 1fr;gap:24px;font-size:13px}
.pay dl{margin:0;display:grid;grid-template-columns:auto 1fr;gap:2px 14px}.pay dt{color:#8a7f73}.pay dd{margin:0;font-weight:600}
.foot{margin-top:32px;padding-top:14px;border-top:1px solid #eee7dd;text-align:center;font-size:12px;color:#8a7f73}
.seal{position:absolute;left:50%;top:52%;width:300px;height:300px;margin:-150px 0 0 -150px;transform:rotate(-22deg);opacity:.16;pointer-events:none;display:flex;align-items:center;justify-content:center;flex-direction:column;border:10px double #1b8a4a;border-radius:50%;color:#1b8a4a;text-align:center}
.seal b{font-size:76px;line-height:1;letter-spacing:.06em}.seal span{font-size:15px;letter-spacing:.2em;text-transform:uppercase;margin-top:8px;font-weight:700}
@media(max-width:560px){.sheet{padding:26px 18px}.parties,.pay{grid-template-columns:1fr}.title{text-align:left}}
@media print{body{background:#fff}.sheet{margin:0;box-shadow:none;max-width:none;padding:0 4px}}
`;

export function invoiceHtml(inv, business = "", origin = "") {
	const day = (v) => (v ? esc(new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })) : "—");
	const tax = (inv.lines || []).filter((l) => /^tax\b/i.test(l.desc || ""));
	const items = (inv.lines || []).filter((l) => !tax.includes(l));
	const total = (l) => Number(l.total ?? l.qty * l.price) || 0;
	const rows = items.map((l) => `<tr><td>${esc(l.desc)}</td><td class="r">${esc(l.qty)}</td><td class="r">${esc(money(l.price))}</td><td class="r">${esc(money(total(l)))}</td></tr>`).join("");
	const subtotal = items.reduce((t, l) => t + total(l), 0);
	const taxRows = tax.map((l) => `<div><span>${esc(l.desc)}</span><span>${esc(money(total(l)))}</span></div>`).join("");
	const status = String(inv.status || "unpaid");
	const paid = status === "paid";
	const period = inv.periodStart ? `${day(inv.periodStart)} to ${day(inv.periodEnd)}` : esc(inv.period || "");
	return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Invoice ${esc(inv.number)}</title><style>${CSS}</style></head><body>
<div class="sheet">
${paid ? `<div class="seal" aria-hidden="true"><b>PAID</b><span>${day(inv.paidAtUtc)}</span></div>` : ""}
<div class="head">
<img class="logo" src="${esc(origin)}/assets/ceylonry-pos-logo.png" alt="Ceylonry POS">
<div class="title"><h1>INVOICE</h1><div class="no">${esc(inv.number)}</div><span class="tag ${esc(status)}">${esc(STATUS[status] || "Unpaid")}</span></div>
</div>
<div class="parties">
<div><div class="k">From</div><b>${esc(SELLER)}</b><div class="muted">Ceylonry POS subscription</div></div>
<div><div class="k">Billed to</div><b>${esc(business || "Customer")}</b>${inv.tier ? `<div class="muted">POS ${esc(String(inv.tier).charAt(0).toUpperCase() + String(inv.tier).slice(1))} plan</div>` : ""}</div>
</div>
<div class="meta"><div>Issued<b>${day(inv.createdAtUtc)}</b></div><div>Due date<b>${day(inv.dueDate)}</b></div><div>Service period<b>${period || "—"}</b></div>${paid ? `<div>Paid on<b>${day(inv.paidAtUtc)}</b></div>` : ""}</div>
<table><thead><tr><th>Description</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>${rows}</tbody></table>
<div class="sum"><div><span>Subtotal</span><span>${esc(money(subtotal))}</span></div>${taxRows}<div class="grand"><span>${paid ? "Amount paid" : "Total due"}</span><span>${esc(money(inv.amount))}</span></div></div>
${inv.note ? `<p class="muted">${esc(inv.note)}</p>` : ""}
${paid ? "" : `<div class="pay"><div><div class="k">Pay by card</div>Sign in at dashboard.ceylonrylabs.io, open Billing &amp; Payments and choose Pay by card, or turn on Auto pay.</div>
<div><div class="k">Or bank transfer</div><dl>${BANK.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join("")}<dt>Reference</dt><dd>${esc(inv.number)}</dd></dl></div></div>`}
<div class="foot">Thank you for choosing Ceylonry POS. This is a computer-generated invoice and needs no signature.</div>
</div></body></html>`;
}

/** Opens the invoice in a new tab. With `print` the Print dialog opens too, where "Save as PDF" downloads it. */
export function openInvoice(inv, business, print = false) {
	const url = URL.createObjectURL(new Blob([invoiceHtml(inv, business, location.origin)], { type: "text/html" }));
	const w = window.open(url, "_blank");
	if (w && print) w.addEventListener("load", () => setTimeout(() => w.print(), 400)); // after the logo has loaded
	setTimeout(() => URL.revokeObjectURL(url), 60000);
	return !!w;
}
