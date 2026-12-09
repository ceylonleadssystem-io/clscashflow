/**
 * Supplier Bills section of the Purchasing page: invoices checked against orders (with what needs review), what is owed or overdue,
 * and the payments made.
 */
import { useState } from "react";
import { Kpi } from "../../components/ui";
import { INVOICE_STATUS, balanceOf, paymentState } from "../../domain/supplierBilling";
import { money, today } from "../../domain/format";
import { useData } from "../../store/DataProvider";
import { InvoiceModal, PaymentModal } from "../../modals/BillModals";

const badge = {
	matched: { background: "#e3f5ea", color: "#168653" },
	flagged: { background: "#fde9e7", color: "#a5362b" },
	approved: { background: "#e3f5ea", color: "#168653" },
	disputed: { background: "#eee", color: "#666" },
};

export function SupplierBills() {
	const data = useData();
	const [invoice, setInvoice] = useState(null); // null | "" (new) | id
	const [pay, setPay] = useState(null);
	const day = today();
	const live = data.supplierInvoices.filter((i) => i.status !== "disputed");
	const owing = (list) => list.reduce((s, i) => s + balanceOf(i, data.supplierPayments), 0);
	const overdue = live.filter((i) => paymentState(i, data.supplierPayments, day).overdue);
	return (
		<>
			<div className="grid4" style={{ marginTop: 16 }}>
				<Kpi label="Invoices to review" value={data.supplierInvoices.filter((i) => i.status === "flagged").length} note="Differences from the order" />
				<Kpi label="Owed to suppliers" value={money(owing(live))} />
				<Kpi label="Overdue" value={money(owing(overdue))} note={overdue.length ? `${overdue.length} invoice${overdue.length === 1 ? "" : "s"}` : ""} />
				<Kpi label="Paid to suppliers" value={money(data.supplierPayments.reduce((s, p) => s + p.amount, 0))} />
			</div>
			<div className="panel" style={{ marginTop: 16 }}>
				<div className="panel-head">
					<div>
						<div className="panel-title">Supplier Invoices</div>
						<div className="muted">Checked against the order and the goods accepted. Invoices with differences need approval before they can be paid.</div>
					</div>
					<button className="btn" id="new-invoice" onClick={() => setInvoice("")}>
						+ Record invoice
					</button>
				</div>
				<div className="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Number</th>
								<th>Supplier invoice</th>
								<th>Order</th>
								<th>Supplier</th>
								<th>Due</th>
								<th>Total</th>
								<th>Balance</th>
								<th>Check</th>
								<th>Payment</th>
							</tr>
						</thead>
						<tbody id="invoice-table">
							{data.supplierInvoices.map((i) => {
								const state = paymentState(i, data.supplierPayments, day);
								return (
									<tr key={i.id}>
										<td>
											<button className="btn out" onClick={() => setInvoice(i.id)}>
												{i.number}
											</button>
										</td>
										<td>{i.supplierInvoiceNo}</td>
										<td>{i.poNumber}</td>
										<td>{i.supplierName}</td>
										<td>{i.dueDate || "-"}</td>
										<td>{money(i.total)}</td>
										<td>{money(balanceOf(i, data.supplierPayments))}</td>
										<td>
											<span className="badge" style={badge[i.status]}>
												{INVOICE_STATUS[i.status]}
											</span>
										</td>
										<td style={state.overdue ? { color: "#a5362b" } : {}}>
											{i.status === "disputed" ? "-" : state.label}
											{state.overdue && " · overdue"}
										</td>
									</tr>
								);
							})}
							{!data.supplierInvoices.length && (
								<tr>
									<td colSpan="9">No supplier invoices yet. Record one against an approved order.</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</div>
			<div className="panel" style={{ marginTop: 16 }}>
				<div className="panel-head">
					<div>
						<div className="panel-title">Supplier Payments</div>
						<div className="muted">Money paid against invoices</div>
					</div>
				</div>
				<div className="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Payment</th>
								<th>Date</th>
								<th>Supplier</th>
								<th>Invoice</th>
								<th>Amount</th>
								<th>Method</th>
								<th>Reference</th>
							</tr>
						</thead>
						<tbody id="payment-table">
							{data.supplierPayments.map((p) => (
								<tr key={p.id}>
									<td>{p.number}</td>
									<td>{p.date}</td>
									<td>{p.supplierName}</td>
									<td>{p.invoiceNumber}</td>
									<td>{money(p.amount)}</td>
									<td>{p.method}</td>
									<td>{p.reference || "-"}</td>
								</tr>
							))}
							{!data.supplierPayments.length && (
								<tr>
									<td colSpan="7">No payments recorded yet.</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</div>
			<InvoiceModal
				id={invoice}
				open={invoice !== null}
				onClose={() => setInvoice(null)}
				onPay={(id) => {
					setInvoice(null);
					setPay(id);
				}}
			/>
			<PaymentModal invoiceId={pay} open={pay !== null} onClose={() => setPay(null)} />
		</>
	);
}
