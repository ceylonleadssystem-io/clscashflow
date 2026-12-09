/**
 * Supplier billing dialogs: record an invoice and see how it compares with the order and the accepted goods, review one that has
 * differences, and record a payment.
 */
import { useEffect, useMemo, useState } from "react";
import { FieldError, Modal, ModalBody, NumberInput, focusFirstInvalid } from "../components/ui";
import { hasErrors, receivingProgress } from "../domain/purchasing";
import { INVOICE_STATUS, PAYMENT_METHODS, balanceOf, billableQty, invoiceCheck, invoiceFieldErrors, isPayable, paymentFieldErrors } from "../domain/supplierBilling";
import { money, today } from "../domain/format";
import { userName } from "../domain/names";
import { useData } from "../store/DataProvider";
import { usePos } from "../store/PosProvider";

const num = (v) => String(v ?? "").replace(/,/g, "");
const blank = () => ({ id: "", purchaseOrderId: "", supplierInvoiceNo: "", invoiceDate: today(), dueDate: "", discountPct: "", taxPct: "", notes: "", lines: [] });
const warn = { background: "#fff2d7", color: "#7a4d0a", padding: "10px 12px", borderRadius: 8, marginTop: 12 };
const good = { background: "#e3f5ea", color: "#13663f", padding: "10px 12px", borderRadius: 8, marginTop: 12 };

const Totals = ({ t, label }) => (
	<div style={{ textAlign: "right", marginTop: 8 }}>
		<div className="muted">{label}</div>
		<div>Subtotal: {money(t.subtotal)}</div>
		{t.discount > 0 && <div>Discount: −{money(t.discount)}</div>}
		{t.tax > 0 && <div>Tax: {money(t.tax)}</div>}
		<div className="panel-title">Total: {money(t.total)}</div>
	</div>
);

/** Record a supplier invoice (`id` "") or open one: a saved invoice is read-only with its differences, history, payments and actions. */
export function InvoiceModal({ id, open, onClose, onPay }) {
	const data = useData();
	const { svc, can } = usePos();
	const inv = id ? data.supplierInvoices.find((i) => i.id === id) : null;
	const [f, setF] = useState(blank);
	const [tried, setTried] = useState(false);
	useEffect(() => {
		if (open) {
			setF(blank());
			setTried(false);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, id]);
	const orders = useMemo(() => data.purchaseOrders.filter((o) => ["approved", "partly_received", "received"].includes(o.status)), [data.purchaseOrders]);
	if (!open) return null;
	const po = inv ? data.purchaseOrders.find((o) => o.id === inv.purchaseOrderId) : data.purchaseOrders.find((o) => o.id === f.purchaseOrderId);
	const pickOrder = (poId) => {
		const o = data.purchaseOrders.find((x) => x.id === poId);
		if (!o) return setF((v) => ({ ...v, purchaseOrderId: "", lines: [] }));
		const billable = billableQty(o, data.goodsReceipts, data.supplierInvoices);
		setF((v) => ({ ...v, purchaseOrderId: poId, discountPct: String(o.discountPct || ""), taxPct: String(o.taxPct || ""), lines: o.lines.map((l, i) => ({ lineIndex: i, qty: billable[i] ? String(billable[i]) : "", price: String(l.price) })) }));
	};
	const setLine = (i, patch) => setF((v) => ({ ...v, lines: v.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
	const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
	const clean = { ...f, discountPct: num(f.discountPct), taxPct: num(f.taxPct), lines: f.lines.map((l) => ({ ...l, qty: num(l.qty), price: num(l.price) })) };
	const check = !inv && po ? invoiceCheck(po, data.goodsReceipts, data.supplierInvoices, clean) : null;
	const payments = inv ? data.supplierPayments.filter((p) => p.invoiceId === inv.id) : [];
	const left = inv ? balanceOf(inv, data.supplierPayments) : 0;
	const progress = !inv && po ? receivingProgress(po, data.goodsReceipts) : [];
	const errors = invoiceFieldErrors(clean, po, data.supplierInvoices);
	const show = tried ? errors : {};
	const save = async () => {
		if (hasErrors(errors)) return setTried(true), void focusFirstInvalid("invoice-modal");
		if (await svc.purchasing.saveSupplierInvoice(clean)) onClose();
	};
	const review = async (decision) => {
		if (await svc.purchasing.reviewSupplierInvoice(inv.id, decision)) onClose();
	};
	const footer = inv ? (
		<>
			<button className="btn out" onClick={onClose}>
				Close
			</button>
			{["flagged", "disputed"].includes(inv.status) && can("purchasing.approve") && (
				<button className="btn out" onClick={() => review("approved")}>
					Approve for payment
				</button>
			)}
			{inv.status !== "disputed" && !payments.length && can("purchasing.approve") && (
				<button className="btn danger" onClick={() => review("disputed")}>
					Dispute
				</button>
			)}
			{isPayable(inv) && left > 0 && can("purchasing.pay") && (
				<button className="btn" onClick={() => onPay(inv.id)}>
					Record payment
				</button>
			)}
		</>
	) : (
		<>
			<button className="btn out" onClick={onClose}>
				Cancel
			</button>
			<button className="btn" onClick={save}>
				Save invoice
			</button>
		</>
	);
	return (
		<Modal
			id="invoice-modal"
			open
			title={inv ? `${inv.number} · ${INVOICE_STATUS[inv.status]}` : "Record Supplier Invoice"}
			subtitle={inv ? `${inv.supplierName} · invoice ${inv.supplierInvoiceNo} for ${inv.poNumber}` : "Checked against the order and the goods accepted so far."}
			onClose={onClose}
			boxStyle={{ width: "min(960px,100%)" }}
			footer={footer}
		>
			<ModalBody>
				{!inv && (
					<div className="form-grid" style={{ alignItems: "start" }}>
						<div className="field">
							<label htmlFor="inv-po">Purchase order *</label>
							<select className="input" id="inv-po" value={f.purchaseOrderId} onChange={(e) => pickOrder(e.target.value)} aria-invalid={!!show.purchaseOrderId} aria-describedby="inv-po-err">
								<option value="">{orders.length ? "Select order" : "No approved orders yet"}</option>
								{orders.map((o) => (
									<option key={o.id} value={o.id}>
										{o.number} · {o.supplierName}
									</option>
								))}
							</select>
							<FieldError id="inv-po-err" message={show.purchaseOrderId} />
						</div>
						<div className="field">
							<label htmlFor="inv-no">Supplier's invoice number *</label>
							<input className="input" id="inv-no" value={f.supplierInvoiceNo} onChange={set("supplierInvoiceNo")} maxLength={60} aria-invalid={!!show.supplierInvoiceNo} aria-describedby="inv-no-err" />
							<FieldError id="inv-no-err" message={show.supplierInvoiceNo} />
						</div>
						<div className="field">
							<label htmlFor="inv-date">Invoice date</label>
							<input className="input" id="inv-date" type="date" value={f.invoiceDate} onChange={set("invoiceDate")} aria-invalid={!!show.invoiceDate} aria-describedby="inv-date-err" />
							<FieldError id="inv-date-err" message={show.invoiceDate} />
						</div>
						<div className="field">
							<label htmlFor="inv-due">Payment due</label>
							<input className="input" id="inv-due" type="date" value={f.dueDate} onChange={set("dueDate")} min={f.invoiceDate || undefined} aria-invalid={!!show.dueDate} aria-describedby="inv-due-err" />
							<FieldError id="inv-due-err" message={show.dueDate} />
						</div>
					</div>
				)}
				{!inv && po && (
					<>
						<div className="table-wrap" style={{ marginTop: 14 }}>
							<table>
								<thead>
									<tr>
										<th>Item</th>
										<th>Ordered</th>
										<th>Accepted</th>
										<th>Can be billed</th>
										<th>Billed qty</th>
										<th>Unit price (agreed)</th>
										<th>Differences</th>
									</tr>
								</thead>
								<tbody>
									{po.lines.map((l, i) => {
										const row = check.rows.find((r) => r.lineIndex === i);
										return (
											<tr key={i}>
												<td>{l.description}</td>
												<td>{l.qty}</td>
												<td>{progress[i].accepted}</td>
												<td>{row ? row.billable : billableQty(po, data.goodsReceipts, data.supplierInvoices)[i]}</td>
												<td style={{ minWidth: 80 }}>
													<NumberInput aria-label={`Billed quantity for line ${i + 1}`} value={f.lines[i]?.qty ?? ""} onChange={(v) => setLine(i, { qty: v })} aria-invalid={!!show.lines?.[i]?.qty} aria-describedby={`inv-l${i}-q`} />
													<FieldError id={`inv-l${i}-q`} message={show.lines?.[i]?.qty} />
												</td>
												<td style={{ minWidth: 120 }}>
													<NumberInput aria-label={`Billed unit price for line ${i + 1}`} value={f.lines[i]?.price ?? ""} onChange={(v) => setLine(i, { price: v })} aria-invalid={!!show.lines?.[i]?.price} aria-describedby={`inv-l${i}-p`} />
													<FieldError id={`inv-l${i}-p`} message={show.lines?.[i]?.price} />
													<div className="muted">agreed {money(l.price)}</div>
												</td>
												<td>
													{row?.qtyDiff > 0 && <div style={{ color: "#a5362b" }}>+{row.qtyDiff} over</div>}
													{row?.qtyDiff < 0 && <div className="muted">{-row.qtyDiff} still to bill</div>}
													{row?.priceDiff !== 0 && row && <div style={{ color: "#a5362b" }}>{row.priceDiff > 0 ? "+" : ""}{row.priceDiff} per unit</div>}
													{row && row.qtyDiff <= 0 && row.priceDiff === 0 && "-"}
												</td>
											</tr>
										);
									})}
								</tbody>
							</table>
						</div>
						<FieldError id="inv-items-err" message={show.items} />
						<div className="form-grid" style={{ marginTop: 14, alignItems: "start" }}>
							<div className="field">
								<label htmlFor="inv-discount">Discount % on the invoice</label>
								<NumberInput id="inv-discount" value={f.discountPct} onChange={(v) => setF((x) => ({ ...x, discountPct: v }))} aria-invalid={!!show.discountPct} aria-describedby="inv-discount-err" />
								<FieldError id="inv-discount-err" message={show.discountPct} />
							</div>
							<div className="field">
								<label htmlFor="inv-tax">Tax % on the invoice</label>
								<NumberInput id="inv-tax" value={f.taxPct} onChange={(v) => setF((x) => ({ ...x, taxPct: v }))} aria-invalid={!!show.taxPct} aria-describedby="inv-tax-err" />
								<FieldError id="inv-tax-err" message={show.taxPct} />
							</div>
							<div className="field full">
								<label htmlFor="inv-notes">Notes</label>
								<input className="input" id="inv-notes" value={f.notes} onChange={set("notes")} maxLength={300} />
							</div>
						</div>
						{check.rows.length > 0 &&
							(check.flags.length ? (
								<div style={warn} role="status">
									<b>Differences to review before payment</b>
									{check.flags.map((x, i) => (
										<div key={i}>{x}</div>
									))}
								</div>
							) : (
								<div style={good} role="status">
									Matches the order and the accepted goods. It can be paid once saved.
								</div>
							))}
						<Totals t={check.billed} label="Invoice" />
						{check.totalDiff !== 0 && <div className="muted" style={{ textAlign: "right" }}>Agreed total {money(check.expected.total)} · difference {money(check.totalDiff)}</div>}
					</>
				)}
				{inv && (
					<>
						<div className="table-wrap">
							<table>
								<thead>
									<tr>
										<th>Item</th>
										<th>Billed qty</th>
										<th>Could be billed</th>
										<th>Billed price</th>
										<th>Agreed price</th>
									</tr>
								</thead>
								<tbody>
									{inv.lines.map((l) => (
										<tr key={l.lineIndex}>
											<td>{l.description}</td>
											<td>
												{l.qty} {l.unit}
											</td>
											<td style={l.qty > l.billable ? { color: "#a5362b" } : {}}>{l.billable}</td>
											<td style={l.price !== l.agreedPrice ? { color: "#a5362b" } : {}}>{money(l.price)}</td>
											<td>{money(l.agreedPrice)}</td>
										</tr>
									))}
								</tbody>
							</table>
						</div>
						{inv.flags?.length > 0 && (
							<div style={warn}>
								<b>Differences found</b>
								{inv.flags.map((x, i) => (
									<div key={i}>{x}</div>
								))}
							</div>
						)}
						<Totals t={inv} label="Invoice" />
						<div className="muted" style={{ textAlign: "right" }}>
							Agreed total {money(inv.expectedTotal)} · Paid {money(inv.total - left)} · Owing {money(left)}
						</div>
						{payments.length > 0 && (
							<div style={{ marginTop: 14 }}>
								<div className="label">Payments</div>
								{payments.map((p) => (
									<div key={p.id} className="muted">
										{p.date} · {p.number} · {money(p.amount)} · {p.method}
										{p.reference ? " · " + p.reference : ""}
									</div>
								))}
							</div>
						)}
						{inv.history?.length > 0 && (
							<div style={{ marginTop: 14 }}>
								<div className="label">History</div>
								{inv.history.map((h, i) => (
									<div key={i} className="muted">
										{new Date(h.at).toLocaleString()} · {INVOICE_STATUS[h.status] || h.status} · {userName(data.users, h.userId, "System")}
										{h.note ? " · " + h.note : ""}
									</div>
								))}
							</div>
						)}
					</>
				)}
			</ModalBody>
		</Modal>
	);
}

/** Record a payment against the invoice `invoiceId` (null when closed). */
export function PaymentModal({ invoiceId, open, onClose }) {
	const data = useData();
	const { svc } = usePos();
	const inv = data.supplierInvoices.find((i) => i.id === invoiceId);
	const [f, setF] = useState({ amount: "", date: today(), method: PAYMENT_METHODS[0], reference: "", note: "" });
	const [tried, setTried] = useState(false);
	useEffect(() => {
		if (open) setTried(false);
		if (open && inv) setF({ amount: String(balanceOf(inv, data.supplierPayments)), date: today(), method: PAYMENT_METHODS[0], reference: "", note: "" });
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, invoiceId]);
	if (!open || !inv) return null;
	const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
	const errors = paymentFieldErrors(inv, data.supplierPayments, { ...f, amount: num(f.amount) });
	const show = tried ? errors : {};
	const save = async () => {
		if (hasErrors(errors)) return setTried(true), void focusFirstInvalid("payment-modal");
		if (await svc.purchasing.recordSupplierPayment(inv.id, { ...f, amount: num(f.amount) })) onClose();
	};
	return (
		<Modal
			id="payment-modal"
			open
			title={`Pay ${inv.supplierName}`}
			subtitle={`${inv.number} · invoice ${inv.supplierInvoiceNo} · owing ${money(balanceOf(inv, data.supplierPayments))}`}
			onClose={onClose}
			footer={
				<>
					<button className="btn out" onClick={onClose}>
						Cancel
					</button>
					<button className="btn" onClick={save}>
						Record payment
					</button>
				</>
			}
		>
			<ModalBody>
				<FieldError id="pay-general-err" message={errors.general} />
				<div className="form-grid" style={{ alignItems: "start" }}>
					<div className="field">
						<label htmlFor="pay-amount">Amount paid *</label>
						<NumberInput id="pay-amount" value={f.amount} onChange={(v) => setF((x) => ({ ...x, amount: v }))} aria-invalid={!!show.amount} aria-describedby="pay-amount-err" autoFocus />
						<FieldError id="pay-amount-err" message={show.amount} />
					</div>
					<div className="field">
						<label htmlFor="pay-date">Date paid</label>
						<input className="input" id="pay-date" type="date" value={f.date} onChange={set("date")} aria-invalid={!!show.date} aria-describedby="pay-date-err" />
						<FieldError id="pay-date-err" message={show.date} />
					</div>
					<div className="field">
						<label htmlFor="pay-method">Method</label>
						<select className="input" id="pay-method" value={f.method} onChange={set("method")}>
							{PAYMENT_METHODS.map((m) => (
								<option key={m}>{m}</option>
							))}
						</select>
					</div>
					<div className="field">
						<label htmlFor="pay-ref">Reference</label>
						<input className="input" id="pay-ref" value={f.reference} onChange={set("reference")} maxLength={60} placeholder="Transfer or cheque number" />
					</div>
					<div className="field full">
						<label htmlFor="pay-note">Note</label>
						<input className="input" id="pay-note" value={f.note} onChange={set("note")} maxLength={200} />
					</div>
				</div>
			</ModalBody>
		</Modal>
	);
}
