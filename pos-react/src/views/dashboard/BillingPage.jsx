/** Dashboard > Billing and payments: the business's POS invoices, with view, download (print to PDF) and pay by card (OnePay). */
import { useCallback, useEffect, useState } from "react";
import { Panel } from "../../components/ui";
import { money } from "../../domain/format";
import { openInvoice } from "../../domain/invoiceDoc";
import { billingCall } from "../../services/dashboardBilling";
import { useData } from "../../store/DataProvider";
import { useSession } from "../../store/SessionProvider";

const day = (v) => (v ? new Date(v).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "");

export function BillingPage() {
	const { auth } = useSession();
	const { settings } = useData();
	const [state, setState] = useState({ loading: true, invoices: [], cardEnabled: false });
	const [phone, setPhone] = useState(settings.phone || "");
	const [msg, setMsg] = useState(() => (new URLSearchParams(location.search).get("paid") ? "Thank you. Your card payment is being confirmed; the invoice shows Paid in a minute." : ""));
	const load = useCallback(async () => {
		const r = await billingCall(auth, { action: "invoices" });
		setState(r.ok ? { loading: false, invoices: r.invoices || [], cardEnabled: !!r.cardEnabled } : { loading: false, invoices: [], cardEnabled: false });
		if (!r.ok) setMsg(r.message);
	}, [auth]);
	useEffect(() => {
		load();
	}, [load]);
	const pay = async (inv) => {
		setMsg("Opening the secure card page...");
		const r = await billingCall(auth, { action: "pay", invoiceId: inv.id, phone });
		if (r.ok && r.url) location.assign(r.url);
		else setMsg(r.message || "Could not start the card payment.");
	};
	const pending = state.invoices.filter((i) => i.status === "unpaid");
	return (
		<section className="view active" id="dashboard-billing">
			<Panel title="Pending invoices" subtitle={pending.length ? pending.length + " waiting for payment" : "Nothing is waiting for payment."}>
				{state.cardEnabled && pending.length > 0 && (
					<label className="field" style={{ maxWidth: 320, display: "block", marginBottom: 10 }}>
						<span className="label">Contact phone for card payments</span>
						<input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="+94771234567" value={phone} onChange={(e) => setPhone(e.target.value)} />
					</label>
				)}
				<div role="status" className="muted" style={{ marginBottom: 8 }}>{msg}</div>
				<InvoiceTable rows={pending} loading={state.loading} empty="No pending invoices." business={settings.business} onPay={state.cardEnabled ? pay : null} />
			</Panel>
			<Panel title="All invoices" style={{ marginTop: 12 }}>
				<InvoiceTable rows={state.invoices} loading={state.loading} empty="No invoices yet." business={settings.business} />
			</Panel>
		</section>
	);
}

function InvoiceTable({ rows, loading, empty, business, onPay }) {
	if (loading) return <div className="empty" role="status">Loading…</div>;
	if (!rows.length) return <div className="empty">{empty}</div>;
	return (
		<div className="table-wrap">
			<table className="table">
				<thead>
					<tr><th>Invoice</th><th>Issued</th><th>Due</th><th>Amount</th><th>Status</th><th /></tr>
				</thead>
				<tbody>
					{rows.map((inv) => (
						<tr key={inv.id}>
							<td>{inv.number}</td>
							<td>{day(inv.createdAtUtc)}</td>
							<td>{day(inv.dueDate)}</td>
							<td>{money(inv.amount)}</td>
							<td>{inv.status === "paid" ? "Paid" : inv.status === "void" ? "Void" : "Unpaid"}</td>
							<td style={{ whiteSpace: "nowrap" }}>
								<button className="btn out" type="button" onClick={() => openInvoice(inv, business)}>View / Download</button>{" "}
								{onPay && inv.status === "unpaid" && (
									<button className="btn gold" type="button" onClick={() => onPay(inv)}>Pay by card</button>
								)}
							</td>
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}
