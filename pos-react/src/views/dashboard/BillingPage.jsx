/** Dashboard > Billing and payments: the business's POS invoices, with view, download (print to PDF) and pay by card (OnePay). */
import { useCallback, useEffect, useState } from "react";
import { Panel } from "../../components/ui";
import { money } from "../../domain/format";
import { openInvoice } from "../../domain/invoiceDoc";
import { billingCall } from "../../services/dashboardBilling";
import { useData } from "../../store/DataProvider";
import { useSession } from "../../store/SessionProvider";

const NW = { whiteSpace: "nowrap" };
const pad = { padding: "12px 16px" };
const day = (v) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

export function BillingPage() {
	const { auth } = useSession();
	const { settings } = useData();
	const [state, setState] = useState({ loading: true, invoices: [], cardEnabled: false, hasPhone: false, autopay: false, invoiceBilling: false });
	const [phone, setPhone] = useState(settings.phone || "");
	const [msg, setMsg] = useState(() => (new URLSearchParams(location.search).get("paid") ? "Thank you. Your card payment is being confirmed; the invoice shows Paid in a minute." : ""));
	const load = useCallback(async () => {
		const r = await billingCall(auth, { action: "invoices" });
		setState(r.ok ? { loading: false, invoices: r.invoices || [], cardEnabled: !!r.cardEnabled, hasPhone: !!r.hasPhone, autopay: !!r.autopay, invoiceBilling: !!r.invoiceBilling } : { loading: false, invoices: [], cardEnabled: false, hasPhone: false, autopay: false, invoiceBilling: false });
		if (!r.ok) setMsg(r.message);
	}, [auth]);
	useEffect(() => {
		load();
	}, [load]);
	const pay = async (inv) => {
		setMsg("Opening the secure card page...");
		const r = await billingCall(auth, { action: "pay", invoiceId: inv.id, phone });
		if (r.ok && r.url) location.assign(r.url);
		else {
			if (r.needPhone) setState((s) => ({ ...s, hasPhone: false }));
			setMsg(r.message || "Could not start the card payment.");
		}
	};
	const autopay = async (on) => {
		setMsg(on ? "Opening the secure card page..." : "Turning auto pay off...");
		const r = await billingCall(auth, { action: on ? "autopayOn" : "autopayOff" });
		if (r.ok && r.url) location.assign(r.url);
		else if (r.ok) {
			setState((s) => ({ ...s, autopay: false }));
			setMsg("Auto pay is off.");
		} else setMsg(r.message || "Could not change auto pay.");
	};
	const pending = state.invoices.filter((i) => i.status === "unpaid");
	return (
		<section className="view active" id="dashboard-billing">
			<Panel title="Pending invoices" subtitle={pending.length ? pending.length + " waiting for payment" : "Nothing is waiting for payment."}>
				{state.cardEnabled && pending.length > 0 && !state.hasPhone && (
					<label className="field" style={{ ...pad, maxWidth: 352, display: "block", paddingBottom: 0 }}>
						<span className="label">Contact phone for card payments</span>
						<input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="+94771234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
					</label>
				)}
				{msg && <div role="status" className="muted" style={{ ...pad, paddingBottom: 0 }}>{msg}</div>}
				<InvoiceTable rows={pending} loading={state.loading} empty="No pending invoices." business={settings.business} onPay={state.cardEnabled ? pay : null} hideStatus />
			</Panel>
			{state.cardEnabled && state.invoiceBilling && (
				<Panel title="Auto pay" subtitle={state.autopay ? "On: each invoice is charged to your saved card on its due date." : "Off: you pay each invoice yourself."} style={{ marginTop: 12 }}>
					<p className="muted" style={{ ...pad, paddingBottom: 8, margin: 0 }}>
						{state.autopay
							? "Invoices are created on the 5th and charged on the 10th. Turning it off does not remove your card from OnePay."
							: "Save a card once and every invoice is charged to it on the 10th, so the POS is never deactivated for a missed payment."}
					</p>
					{new URLSearchParams(location.search).get("autopay") && !state.autopay && <p role="status" className="muted" style={{ ...pad, paddingTop: 0, margin: 0 }}>Your card is being saved. Auto pay switches on in a minute; reload this page to see it.</p>}
					<div style={{ ...pad, paddingTop: 4 }}>
						<button className="btn gold" type="button" onClick={() => autopay(!state.autopay)}>{state.autopay ? "Turn off auto pay" : "Turn on auto pay"}</button>
					</div>
				</Panel>
			)}
			<Panel title="All invoices" style={{ marginTop: 12 }}>
				<InvoiceTable rows={state.invoices} loading={state.loading} empty="No invoices yet." business={settings.business} />
			</Panel>
		</section>
	);
}

function InvoiceTable({ rows, loading, empty, business, onPay, hideStatus }) {
	if (loading) return <div className="empty" role="status">Loading…</div>;
	if (!rows.length) return <div className="empty">{empty}</div>;
	return (
		<div className="table-wrap">
			<table className="table" style={{ minWidth: hideStatus ? 680 : 760 }}>
				<thead>
					<tr><th>Invoice</th><th>Period</th><th>Due</th><th>Amount</th>{!hideStatus && <th>Status</th>}<th /></tr>
				</thead>
				<tbody>
					{rows.map((inv) => (
						<tr key={inv.id}>
							<td style={NW}>{inv.number}</td>
							<td style={NW}>{inv.periodStart ? day(inv.periodStart) + " to " + day(inv.periodEnd) : day(inv.createdAtUtc)}</td>
							<td style={NW}>{day(inv.dueDate)}</td>
							<td style={NW}>{money(inv.amount)}</td>
							{!hideStatus && <td style={NW}>{{ paid: "Paid", void: "Void", waived: "Waived" }[inv.status] || "Unpaid"}</td>}
							<td style={NW}>
								<div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
								<button className="btn out" type="button" onClick={() => openInvoice(inv, business)}>View</button>
								<button className="btn out" type="button" onClick={() => openInvoice(inv, business, true)}>Download</button>
								{onPay && inv.status === "unpaid" && (
									<button className="btn gold" type="button" onClick={() => onPay(inv)}>Pay by card</button>
								)}
								</div>
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
