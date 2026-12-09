/**
 * Goods receiving dialogs: record a delivery against a purchase order, and look at a goods received note.
 */
import { useEffect, useState } from "react";
import { FieldError, Modal, ModalBody, NumberInput, focusFirstInvalid } from "../components/ui";
import { hasErrors, receiptFieldErrors, receivingProgress } from "../domain/purchasing";
import { today } from "../domain/format";
import { userName } from "../domain/names";
import { useData } from "../store/DataProvider";
import { usePos } from "../store/PosProvider";

const num = (v) => String(v ?? "").replace(/,/g, "");
const QTY = [
	["accepted", "Accepted"],
	["damaged", "Damaged"],
	["rejected", "Rejected"],
	["excess", "Excess"],
	["missing", "Missing"],
];

/** Record a delivery against the order `poId` (null when closed). */
export function ReceiveGoodsModal({ poId, open, onClose }) {
	const data = useData();
	const { svc } = usePos();
	const po = data.purchaseOrders.find((o) => o.id === poId);
	const [date, setDate] = useState(today());
	const [notes, setNotes] = useState("");
	const [rows, setRows] = useState([]);
	const [tried, setTried] = useState(false);
	useEffect(() => {
		if (!open || !po) return;
		setTried(false);
		setDate(today());
		setNotes("");
		setRows(receivingProgress(po, data.goodsReceipts).map((p, i) => ({ lineIndex: i, accepted: p.outstanding ? String(p.outstanding) : "", damaged: "", rejected: "", excess: "", missing: "", remarks: "" })));
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [open, poId]);
	if (!open || !po) return null;
	const progress = receivingProgress(po, data.goodsReceipts);
	const setRow = (i, patch) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
	const lines = rows.map((r) => ({ ...r, ...Object.fromEntries(QTY.map(([k]) => [k, num(r[k])])) }));
	const errors = { ...receiptFieldErrors(lines, progress), date: date ? "" : "Enter the date received." };
	const show = tried ? errors : {};
	const save = async () => {
		if (hasErrors(errors)) return setTried(true), void focusFirstInvalid("receive-modal");
		if (await svc.purchasing.receiveGoods(po.id, { receivedDate: date, notes, lines })) onClose();
	};
	return (
		<Modal
			id="receive-modal"
			open
			title={`Receive goods · ${po.number}`}
			subtitle={`${po.supplierName}. Only accepted goods are added to stock. Damaged, rejected and missing goods stay outstanding until they are replaced.`}
			onClose={onClose}
			boxStyle={{ width: "min(1000px,100%)" }}
			footer={
				<>
					<button className="btn out" onClick={onClose}>
						Cancel
					</button>
					<button className="btn" onClick={save}>
						Save delivery
					</button>
				</>
			}
		>
			<ModalBody>
				<div className="form-grid" style={{ alignItems: "start" }}>
					<div className="field">
						<label htmlFor="grn-date">Date received</label>
						<input className="input" id="grn-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} aria-invalid={!!show.date} aria-describedby="grn-date-err" />
						<FieldError id="grn-date-err" message={show.date} />
					</div>
					<div className="field">
						<label htmlFor="grn-notes">Delivery note / reference</label>
						<input className="input" id="grn-notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={200} placeholder="Supplier delivery note, vehicle…" />
					</div>
				</div>
				<FieldError id="grn-general-err" message={show.general} />
				<div className="table-wrap" style={{ marginTop: 14 }}>
					<table>
						<thead>
							<tr>
								<th>Item</th>
								<th>Ordered</th>
								<th>Outstanding</th>
								{QTY.map(([k, label]) => (
									<th key={k}>{label}</th>
								))}
								<th>Remarks</th>
							</tr>
						</thead>
						<tbody>
							{po.lines.map((l, i) => (
								<tr key={i}>
									<td style={{ minWidth: 150 }}>{l.description}</td>
									<td>
										{l.qty} {l.unit}
									</td>
									<td>{progress[i].outstanding}</td>
									{QTY.map(([k, label]) => (
										<td key={k} style={{ minWidth: 76 }}>
											<NumberInput aria-label={`${label} for line ${i + 1}`} value={rows[i]?.[k] ?? ""} onChange={(v) => setRow(i, { [k]: v })} aria-invalid={!!show.lines?.[i]?.[k]} aria-describedby={`grn-${i}-${k}`} />
											<FieldError id={`grn-${i}-${k}`} message={show.lines?.[i]?.[k]} />
										</td>
									))}
									<td style={{ minWidth: 180 }}>
										<input className="input" aria-label={`Remarks for line ${i + 1}`} value={rows[i]?.remarks ?? ""} onChange={(e) => setRow(i, { remarks: e.target.value })} maxLength={200} placeholder="Damaged or wrong goods" aria-invalid={!!show.lines?.[i]?.remarks} aria-describedby={`grn-${i}-remarks`} />
										<FieldError id={`grn-${i}-remarks`} message={show.lines?.[i]?.remarks} />
									</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</ModalBody>
		</Modal>
	);
}

/** A goods received note, read-only (`id` null when closed). */
export function ReceiptModal({ id, open, onClose }) {
	const data = useData();
	const r = data.goodsReceipts.find((x) => x.id === id);
	if (!open || !r) return null;
	return (
		<Modal id="receipt-modal" open title={`${r.number} · ${r.poNumber}`} subtitle={`${r.supplierName} · received ${r.receivedDate} by ${userName(data.users, r.receivedBy, "System")}`} onClose={onClose} boxStyle={{ width: "min(900px,100%)" }} footer={<button className="btn out" onClick={onClose}>Close</button>}>
			<ModalBody>
				{r.notes && <p className="muted">{r.notes}</p>}
				<div className="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Item</th>
								<th>Ordered</th>
								{QTY.map(([k, label]) => (
									<th key={k}>{label}</th>
								))}
								<th>Remarks</th>
							</tr>
						</thead>
						<tbody>
							{r.lines.map((l) => (
								<tr key={l.lineIndex}>
									<td>{l.description}</td>
									<td>
										{l.ordered} {l.unit}
									</td>
									{QTY.map(([k]) => (
										<td key={k}>{l[k] || "-"}</td>
									))}
									<td>{l.remarks || "-"}</td>
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</ModalBody>
		</Modal>
	);
}
