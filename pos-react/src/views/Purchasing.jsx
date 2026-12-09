/**
 * Purchasing page: the purchase orders with their status, and the supplier list. Orders are raised, approved and shared from a dialog.
 */
import { useMemo, useState } from "react";
import { Kpi } from "../components/ui";
import { PO_STATUS } from "../domain/purchasing";
import { money } from "../domain/format";
import { useData } from "../store/DataProvider";
import { usePos } from "../store/PosProvider";
import { PurchaseOrderModal, SupplierModal } from "../modals/PurchaseModals";
import { ReceiptModal, ReceiveGoodsModal } from "../modals/ReceivingModals";
import { SupplierBills } from "./purchasing/SupplierBills";

const badge = {
	draft: {},
	submitted: { background: "#fff2d7", color: "#9a6411" },
	approved: { background: "#e3f5ea", color: "#168653" },
	partly_received: { background: "#fff2d7", color: "#9a6411" },
	received: { background: "#e3f5ea", color: "#168653" },
	rejected: { background: "#fde9e7", color: "#a5362b" },
	cancelled: { background: "#eee", color: "#666" },
};

/** Purchasing: purchase orders and suppliers. */
export function Purchasing() {
	const data = useData();
	const { can } = usePos();
	const [status, setStatus] = useState("all");
	const [q, setQ] = useState("");
	const [order, setOrder] = useState(null); // null | "" (new) | id
	const [supplier, setSupplier] = useState(null);
	const [receive, setReceive] = useState(null); // order id of the delivery being recorded
	const [receipt, setReceipt] = useState(null); // goods received note being viewed
	const orders = useMemo(() => {
		const s = q.trim().toLowerCase();
		return data.purchaseOrders.filter((o) => (status === "all" || o.status === status) && (!s || (o.number + " " + o.supplierName).toLowerCase().includes(s)));
	}, [data.purchaseOrders, status, q]);
	const count = (st) => data.purchaseOrders.filter((o) => o.status === st).length;
	const open = data.purchaseOrders.filter((o) => o.status === "approved" || o.status === "partly_received");
	return (
		<section className="view active" id="view-purchasing">
			<div className="grid4">
				<Kpi label="Waiting for approval" value={count("submitted")} />
				<Kpi label="Awaiting delivery" value={open.length} note={money(open.reduce((s, o) => s + o.total, 0))} />
				<Kpi label="Drafts" value={count("draft")} />
				<Kpi label="Suppliers" value={data.suppliers.filter((s) => s.active !== false).length} />
			</div>
			<div className="panel" style={{ marginTop: 16 }}>
				<div className="panel-head">
					<div>
						<div className="panel-title">Purchase Orders</div>
						<div className="muted">{can("purchasing.approve") ? "You can approve or reject submitted orders." : "Submitted orders wait for a manager's approval."}</div>
					</div>
					<div className="tools">
						<input className="input" type="search" aria-label="Search purchase orders" placeholder="Search number or supplier" value={q} onChange={(e) => setQ(e.target.value)} />
						<select className="input" aria-label="Filter by status" value={status} onChange={(e) => setStatus(e.target.value)}>
							<option value="all">All statuses</option>
							{Object.entries(PO_STATUS).map(([k, v]) => (
								<option key={k} value={k}>
									{v}
								</option>
							))}
						</select>
						<button className="btn" id="new-po" onClick={() => setOrder("")}>
							+ New purchase order
						</button>
					</div>
				</div>
				<div className="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Number</th>
								<th>Supplier</th>
								<th>Order date</th>
								<th>Expected</th>
								<th>Total</th>
								<th>Status</th>
							</tr>
						</thead>
						<tbody id="po-table">
							{orders.map((o) => (
								<tr key={o.id} onClick={() => setOrder(o.id)} style={{ cursor: "pointer" }}>
									<td>
										<button className="btn out" onClick={() => setOrder(o.id)}>
											{o.number}
										</button>
									</td>
									<td>{o.supplierName}</td>
									<td>{o.orderDate}</td>
									<td>{o.expectedDate || "-"}</td>
									<td>{money(o.total)}</td>
									<td>
										<span className="badge" style={badge[o.status]}>
											{PO_STATUS[o.status]}
										</span>
									</td>
								</tr>
							))}
							{!orders.length && (
								<tr>
									<td colSpan="6">{data.purchaseOrders.length ? "No purchase orders match." : "No purchase orders yet. Add a supplier, then raise your first order."}</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</div>
			<div className="panel" style={{ marginTop: 16 }}>
				<div className="panel-head">
					<div>
						<div className="panel-title">Goods Received</div>
						<div className="muted">Every delivery recorded against an order</div>
					</div>
				</div>
				<div className="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Note</th>
								<th>Order</th>
								<th>Supplier</th>
								<th>Date</th>
								<th>Accepted</th>
								<th>Damaged / rejected</th>
							</tr>
						</thead>
						<tbody id="receipt-table">
							{data.goodsReceipts.map((r) => {
								const sum = (k) => r.lines.reduce((s, l) => s + (l[k] || 0), 0);
								return (
									<tr key={r.id}>
										<td>
											<button className="btn out" onClick={() => setReceipt(r.id)}>
												{r.number}
											</button>
										</td>
										<td>{r.poNumber}</td>
										<td>{r.supplierName}</td>
										<td>{r.receivedDate}</td>
										<td>{sum("accepted")}</td>
										<td>{sum("damaged") + sum("rejected") || "-"}</td>
									</tr>
								);
							})}
							{!data.goodsReceipts.length && (
								<tr>
									<td colSpan="6">No deliveries recorded yet. Open an approved order and choose Receive goods.</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</div>
			<SupplierBills />
			<div className="panel" style={{ marginTop: 16 }}>
				<div className="panel-head">
					<div>
						<div className="panel-title">Suppliers</div>
						<div className="muted">Who you buy from</div>
					</div>
					<button className="btn" id="new-supplier" onClick={() => setSupplier("")}>
						+ Add supplier
					</button>
				</div>
				<div className="table-wrap">
					<table>
						<thead>
							<tr>
								<th>Name</th>
								<th>Contact</th>
								<th>Phone</th>
								<th>Email</th>
								<th>Status</th>
							</tr>
						</thead>
						<tbody id="supplier-table">
							{[...data.suppliers]
								.sort((a, b) => a.name.localeCompare(b.name))
								.map((s) => (
									<tr key={s.id}>
										<td>
											<button className="btn out" onClick={() => setSupplier(s.id)}>
												{s.name}
											</button>
										</td>
										<td>{s.contact || "-"}</td>
										<td>{s.phone || "-"}</td>
										<td>{s.email || "-"}</td>
										<td>{s.active === false ? "Inactive" : "Active"}</td>
									</tr>
								))}
							{!data.suppliers.length && (
								<tr>
									<td colSpan="5">No suppliers yet.</td>
								</tr>
							)}
						</tbody>
					</table>
				</div>
			</div>
			<PurchaseOrderModal
				id={order}
				open={order !== null}
				onClose={() => setOrder(null)}
				onReceive={(id) => {
					setOrder(null);
					setReceive(id);
				}}
			/>
			<ReceiveGoodsModal poId={receive} open={receive !== null} onClose={() => setReceive(null)} />
			<ReceiptModal id={receipt} open={receipt !== null} onClose={() => setReceipt(null)} />
			<SupplierModal id={supplier} open={supplier !== null} onClose={() => setSupplier(null)} />
		</section>
	);
}
