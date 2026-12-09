/**
 * Purchasing dialogs: add or edit a supplier, and raise, review, approve and share a purchase order.
 */
import { useEffect, useMemo, useState } from "react";
import { FieldError, Modal, ModalBody, NumberInput, focusFirstInvalid } from "../components/ui";
import { STOCK_UNITS } from "../config/constants";
import { PO_STATUS, activeTaxes, canReceive, hasErrors, poEditable, poFieldErrors, poTotals, receivingProgress, supplierFieldErrors, taxRate } from "../domain/purchasing";
import { cleanPhoneInput } from "../domain/validators";
import { money, today } from "../domain/format";
import { userName } from "../domain/names";
import { useData } from "../store/DataProvider";
import { usePos } from "../store/PosProvider";
import { activeLocations } from "../services/pos/locations";

const num = (v) => String(v ?? "").replace(/,/g, "");
const blankSupplier = () => ({ id: "", name: "", contact: "", phone: "", email: "", address: "", notes: "", active: true });
const blankLine = () => ({ itemId: "", description: "", qty: "1", unit: "each", price: "" });

/** Add or edit a supplier (`id` is "" for a new one, null when closed). */
export function SupplierModal({ id, open, onClose }) {
	const data = useData();
	const { svc } = usePos();
	const [f, setF] = useState(blankSupplier);
	const [tried, setTried] = useState(false);
	useEffect(() => {
		if (open) {
			setF({ ...blankSupplier(), ...(data.suppliers.find((s) => s.id === id) || {}) });
			setTried(false);
		}
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, id]);
	const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
	const errors = supplierFieldErrors(f, data.suppliers);
	const show = tried ? errors : {};
	const save = async () => {
		if (hasErrors(errors)) return setTried(true), void focusFirstInvalid("supplier-modal");
		if (await svc.purchasing.saveSupplier(f)) onClose();
	};
	return (
		<Modal
			id="supplier-modal"
			open={open}
			title={id ? "Edit Supplier" : "Add Supplier"}
			onClose={onClose}
			footer={
				<>
					<button className="btn out" onClick={onClose}>
						Cancel
					</button>
					<button className="btn" onClick={save}>
						Save Supplier
					</button>
				</>
			}
		>
			<ModalBody>
				<div className="form-grid" style={{ alignItems: "start" }}>
					<div className="field">
						<label htmlFor="sup-name">Supplier name *</label>
						<input className="input" id="sup-name" value={f.name} onChange={set("name")} maxLength={80} aria-invalid={!!show.name} aria-describedby="sup-name-err" autoFocus />
						<FieldError id="sup-name-err" message={show.name} />
					</div>
					<div className="field">
						<label htmlFor="sup-contact">Contact person</label>
						<input className="input" id="sup-contact" value={f.contact} onChange={set("contact")} maxLength={80} />
					</div>
					<div className="field">
						<label htmlFor="sup-phone">Phone (WhatsApp)</label>
						<input className="input" id="sup-phone" type="tel" value={f.phone} onChange={(e) => setF((v) => ({ ...v, phone: cleanPhoneInput(e.target.value) }))} maxLength={20} aria-invalid={!!show.phone} aria-describedby="sup-phone-err" />
						<FieldError id="sup-phone-err" message={show.phone} />
					</div>
					<div className="field">
						<label htmlFor="sup-email">Email</label>
						<input className="input" id="sup-email" type="email" value={f.email} onChange={set("email")} maxLength={120} aria-invalid={!!show.email} aria-describedby="sup-email-err" />
						<FieldError id="sup-email-err" message={show.email} />
					</div>
					<div className="field full">
						<label htmlFor="sup-address">Address</label>
						<input className="input" id="sup-address" value={f.address} onChange={set("address")} maxLength={200} />
					</div>
					<div className="field full">
						<label htmlFor="sup-notes">Notes</label>
						<input className="input" id="sup-notes" value={f.notes} onChange={set("notes")} maxLength={200} placeholder="Payment terms, delivery days…" />
					</div>
					<div className="field">
						<label htmlFor="sup-active">Status</label>
						<select className="input" id="sup-active" value={f.active === false ? "no" : "yes"} onChange={(e) => setF((v) => ({ ...v, active: e.target.value === "yes" }))}>
							<option value="yes">Active</option>
							<option value="no">Inactive (hidden from new orders)</option>
						</select>
					</div>
				</div>
			</ModalBody>
		</Modal>
	);
}

/** Raise a new purchase order (`id` ""), or open an existing one: a draft can be edited, any other status is read-only with its actions. */
export function PurchaseOrderModal({ id, open, onClose, onReceive }) {
	const data = useData();
	const { svc, can } = usePos();
	const po = id ? data.purchaseOrders.find((o) => o.id === id) : null;
	const editable = poEditable(po);
	const locations = activeLocations(data);
	const [f, setF] = useState(null);
	const [tried, setTried] = useState(false);
	useEffect(() => {
		if (!open) return;
		setTried(false);
		setF(
			po
				? { ...po, lines: po.lines.map((l) => ({ ...l, qty: String(l.qty), price: String(l.price) })), discountPct: String(po.discountPct || ""), taxId: po.taxId || (po.taxPct > 0 ? "custom" : ""), taxPct: String(po.taxPct || "") }
				: { id: "", supplierId: "", orderDate: today(), expectedDate: "", locationId: locations[0]?.id || "", deliveryNote: "", notes: "", discountPct: "", taxId: "", taxPct: "", lines: [blankLine()] },
		);
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, id]);
	const suppliers = useMemo(() => data.suppliers.filter((s) => s.active !== false || s.id === f?.supplierId).sort((a, b) => a.name.localeCompare(b.name)), [data.suppliers, f?.supplierId]);
	if (!open || !f) return null;
	const set = (k) => (e) => setF((v) => ({ ...v, [k]: e.target.value }));
	const setLine = (i, patch) => setF((v) => ({ ...v, lines: v.lines.map((l, j) => (j === i ? { ...l, ...patch } : l)) }));
	const pick = (i, itemId) => {
		const item = data.inventory.find((x) => x.id === itemId);
		setLine(i, item ? { itemId, description: item.name, unit: item.unit || "each", price: String(item.cost || "") } : { itemId: "" });
	};
	const taxes = activeTaxes(data.settings);
	const listed = taxes.find((t) => t.id === f.taxId);
	const rate = listed ? taxRate(listed.id, taxes) : taxes.length && !f.taxId ? 0 : num(f.taxPct);
	const totals = poTotals(f.lines.map((l) => ({ qty: num(l.qty), price: num(l.price) })), num(f.discountPct), rate);
	const clean = () => ({ ...f, discountPct: num(f.discountPct), taxPct: num(f.taxPct), lines: f.lines.map((l) => ({ ...l, qty: num(l.qty), price: num(l.price) })) });
	const errors = poFieldErrors({ ...clean(), taxPct: rate });
	const show = tried ? errors : {};
	const save = async (submit) => {
		if (hasErrors(errors)) return setTried(true), void focusFirstInvalid("po-modal");
		if (await svc.purchasing.savePurchaseOrder(clean(), submit)) onClose();
	};
	const move = async (status) => {
		if (await svc.purchasing.setPurchaseStatus(po.id, status)) onClose();
	};
	const approver = can("purchasing.approve");
	const buttons = (
		<>
			{editable ? (
				<>
					<button className="btn out" onClick={onClose}>
						Cancel
					</button>
					<button className="btn out" onClick={() => save(false)}>
						Save draft
					</button>
					<button className="btn" onClick={() => save(true)}>
						Submit for approval
					</button>
				</>
			) : (
				<>
					<button className="btn out" onClick={onClose}>
						Close
					</button>
					{canReceive(po) && (
						<button className="btn" onClick={() => onReceive(po.id)}>
							Receive goods
						</button>
					)}
					{po.status === "partly_received" && (
						<button className="btn out" onClick={() => move("received")}>
							Close as received
						</button>
					)}
					{po.status === "rejected" && (
						<button className="btn out" onClick={() => move("draft")}>
							Reopen as draft
						</button>
					)}
					{["draft", "submitted", "approved"].includes(po.status) && (po.status !== "approved" || approver) && (
						<button className="btn danger" onClick={() => move("cancelled")}>
							Cancel order
						</button>
					)}
					{po.status === "submitted" && approver && (
						<>
							<button className="btn danger" onClick={() => move("rejected")}>
								Reject
							</button>
							<button className="btn" onClick={() => move("approved")}>
								Approve
							</button>
						</>
					)}
					{["submitted", "approved"].includes(po.status) && (
						<>
							<button className="btn out" onClick={() => svc.purchasing.printPurchaseOrder(po.id)}>
								Print / PDF
							</button>
							<button className="btn out" onClick={() => svc.purchasing.sharePurchaseOrder(po.id)}>
								WhatsApp
							</button>
						</>
					)}
				</>
			)}
		</>
	);
	return (
		<Modal id="po-modal" open title={po ? `${po.number} · ${PO_STATUS[po.status]}` : "New Purchase Order"} onClose={onClose} boxStyle={{ width: "min(860px,100%)" }} footer={buttons}>
			<ModalBody>
				<fieldset disabled={!editable} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
					<div className="form-grid" style={{ alignItems: "start" }}>
						<div className="field">
							<label htmlFor="po-supplier">Supplier *</label>
							<select className="input" id="po-supplier" value={f.supplierId} onChange={set("supplierId")} aria-invalid={!!show.supplierId} aria-describedby="po-supplier-err">
								<option value="">{suppliers.length ? "Select supplier" : "Add a supplier first"}</option>
								{suppliers.map((s) => (
									<option key={s.id} value={s.id}>
										{s.name}
									</option>
								))}
							</select>
							<FieldError id="po-supplier-err" message={show.supplierId} />
						</div>
						<div className="field">
							<label htmlFor="po-order-date">Order date</label>
							<input className="input" id="po-order-date" type="date" value={f.orderDate} onChange={set("orderDate")} />
						</div>
						<div className="field">
							<label htmlFor="po-expected">Expected delivery</label>
							<input className="input" id="po-expected" type="date" value={f.expectedDate} onChange={set("expectedDate")} min={f.orderDate || undefined} aria-invalid={!!show.expectedDate} aria-describedby="po-expected-err" />
							<FieldError id="po-expected-err" message={show.expectedDate} />
						</div>
						<div className="field">
							<label htmlFor="po-location">Deliver to</label>
							<select className="input" id="po-location" value={f.locationId} onChange={set("locationId")}>
								{locations.map((l) => (
									<option key={l.id} value={l.id}>
										{l.name}
									</option>
								))}
							</select>
						</div>
						<div className="field full">
							<label htmlFor="po-delivery-note">Delivery instructions</label>
							<input className="input" id="po-delivery-note" value={f.deliveryNote} onChange={set("deliveryNote")} maxLength={200} placeholder="Gate, contact person, time window…" />
						</div>
					</div>
					<div className="table-wrap" style={{ marginTop: 14 }}>
						<table>
							<thead>
								<tr>
									<th>Item / description</th>
									<th>Qty</th>
									<th>Unit</th>
									<th>Unit price</th>
									<th>Amount</th>
									<th />
								</tr>
							</thead>
							<tbody>
								{f.lines.map((l, i) => (
									<tr key={i}>
										<td style={{ minWidth: 200 }}>
											{editable && (
												<select className="input" aria-label={`Stock item for line ${i + 1}`} value={l.itemId} onChange={(e) => pick(i, e.target.value)} style={{ marginBottom: 6 }}>
													<option value="">Other / service</option>
													{data.inventory.map((x) => (
														<option key={x.id} value={x.id}>
															{x.name}
														</option>
													))}
												</select>
											)}
											<input className="input" aria-label={`Description for line ${i + 1}`} value={l.description} onChange={(e) => setLine(i, { description: e.target.value })} maxLength={120} placeholder="Description" aria-invalid={!!show.lines?.[i]?.description} aria-describedby={`po-l${i}-d`} />
											<FieldError id={`po-l${i}-d`} message={show.lines?.[i]?.description} />
										</td>
										<td style={{ minWidth: 80 }}>
											<NumberInput aria-label={`Quantity for line ${i + 1}`} value={l.qty} onChange={(v) => setLine(i, { qty: v })} aria-invalid={!!show.lines?.[i]?.qty} aria-describedby={`po-l${i}-q`} />
											<FieldError id={`po-l${i}-q`} message={show.lines?.[i]?.qty} />
										</td>
										<td style={{ minWidth: 90 }}>
											<select className="input" aria-label={`Unit for line ${i + 1}`} value={l.unit} onChange={(e) => setLine(i, { unit: e.target.value })}>
												{[...new Set([...STOCK_UNITS, l.unit].filter(Boolean))].map((u) => (
													<option key={u}>{u}</option>
												))}
											</select>
										</td>
										<td style={{ minWidth: 110 }}>
											<NumberInput aria-label={`Unit price for line ${i + 1}`} value={l.price} onChange={(v) => setLine(i, { price: v })} aria-invalid={!!show.lines?.[i]?.price} aria-describedby={`po-l${i}-p`} />
											<FieldError id={`po-l${i}-p`} message={show.lines?.[i]?.price} />
										</td>
										<td>{money((Number(num(l.qty)) || 0) * (Number(num(l.price)) || 0))}</td>
										<td>
											{editable && f.lines.length > 1 && (
												<button className="btn out" type="button" aria-label={`Remove line ${i + 1}`} onClick={() => setF((v) => ({ ...v, lines: v.lines.filter((_, j) => j !== i) }))}>
													×
												</button>
											)}
										</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
					<FieldError id="po-items-err" message={show.items} />
					{editable && (
						<button className="btn out" type="button" style={{ marginTop: 8 }} onClick={() => setF((v) => ({ ...v, lines: [...v.lines, blankLine()] }))}>
							+ Add item
						</button>
					)}
					<div className="form-grid" style={{ marginTop: 14, alignItems: "start" }}>
						<div className="field">
							<label htmlFor="po-discount">Discount %</label>
							<NumberInput id="po-discount" value={f.discountPct} onChange={(v) => setF((x) => ({ ...x, discountPct: v }))} aria-invalid={!!show.discountPct} aria-describedby="po-discount-err" />
							<FieldError id="po-discount-err" message={show.discountPct} />
						</div>
						{taxes.length > 0 && (
							<div className="field">
								<label htmlFor="po-tax-id">Tax</label>
								<select className="input" id="po-tax-id" value={f.taxId} onChange={set("taxId")}>
									<option value="">No tax</option>
									{taxes.map((t) => (
										<option key={t.id} value={t.id}>
											{t.name} ({taxRate(t.id, taxes)}%)
										</option>
									))}
									{f.taxId && f.taxId !== "custom" && !listed && <option value={f.taxId}>{po?.taxName || "Tax"} ({po?.taxPct}%, no longer active)</option>}
									<option value="custom">Other rate…</option>
								</select>
							</div>
						)}
						{(!taxes.length || f.taxId === "custom") && (
							<div className="field">
								<label htmlFor="po-tax">Tax %</label>
								<NumberInput id="po-tax" value={f.taxPct} onChange={(v) => setF((x) => ({ ...x, taxPct: v }))} aria-invalid={!!show.taxPct} aria-describedby="po-tax-err" />
								<FieldError id="po-tax-err" message={show.taxPct} />
							</div>
						)}
						<div className="field full">
							<label htmlFor="po-notes">Notes for the supplier</label>
							<input className="input" id="po-notes" value={f.notes} onChange={set("notes")} maxLength={300} />
						</div>
					</div>
				</fieldset>
				<div style={{ marginTop: 14, textAlign: "right" }} id="po-totals">
					<div>Subtotal: {money(totals.subtotal)}</div>
					{totals.discount > 0 && <div>Discount: −{money(totals.discount)}</div>}
					{totals.tax > 0 && <div>Tax: {money(totals.tax)}</div>}
					<div className="panel-title">Total: {money(totals.total)}</div>
				</div>
				{po && ["approved", "partly_received", "received"].includes(po.status) && (
					<div className="table-wrap" style={{ marginTop: 14 }} id="po-progress">
						<table>
							<thead>
								<tr>
									<th>Delivery progress</th>
									<th>Ordered</th>
									<th>Accepted</th>
									<th>Outstanding</th>
									<th>Damaged</th>
									<th>Rejected</th>
								</tr>
							</thead>
							<tbody>
								{receivingProgress(po, data.goodsReceipts).map((p, i) => (
									<tr key={i}>
										<td>{po.lines[i].description}</td>
										<td>{p.ordered}</td>
										<td>{p.accepted}</td>
										<td>{p.outstanding}</td>
										<td>{p.damaged || "-"}</td>
										<td>{p.rejected || "-"}</td>
									</tr>
								))}
							</tbody>
						</table>
					</div>
				)}
				{po && po.history?.length > 0 && (
					<div style={{ marginTop: 14 }}>
						<div className="label">History</div>
						{po.history.map((h, i) => (
							<div key={i} className="muted">
								{new Date(h.at).toLocaleString()} · {PO_STATUS[h.status] || h.status} · {userName(data.users, h.userId, "System")}
								{h.note ? " · " + h.note : ""}
							</div>
						))}
					</div>
				)}
			</ModalBody>
		</Modal>
	);
}
