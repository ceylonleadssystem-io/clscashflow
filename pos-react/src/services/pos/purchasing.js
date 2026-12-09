/**
 * Purchasing actions: save suppliers, save purchase orders, move an order through submit / approve / reject / cancel, and print or
 * share the order with the supplier.
 */
import { T } from "../../db/tables";
import { nowIso, today, whatsappPhone } from "../../domain/format";
import { can } from "../../domain/access";
import { PO_FLOW, PO_STATUS, activeTaxes, canReceive, nextGrnNumber, nextPoNumber, poEditable, poError, poTotals, purchaseOrderHtml, purchaseOrderText, receiptError, receivingProgress, statusAfterReceiving, taxRate } from "../../domain/purchasing";
import { printHtmlInFrame } from "../printing/printDocument";
import { applyStockChange, movementRow, newId } from "./common";
import { createLogger } from "../../utils/logger";

const log = createLogger("purchasing");

const trimmed = (v) => String(v ?? "").trim();
const entry = (ctx, status, note = "") => ({ at: nowIso(), userId: ctx.session().userId || "", status, note });

/** Add or edit a supplier; returns the saved supplier, or undefined when the name is missing or already used. */
export async function saveSupplier(ctx, form) {
	const d = ctx.data();
	const name = trimmed(form.name);
	if (!name) return void (await ctx.ui.alert("Enter the supplier's name."));
	if (d.suppliers.some((s) => s.id !== form.id && s.name.toLowerCase() === name.toLowerCase())) return void (await ctx.ui.alert(`${name} is already in the supplier list.`));
	const existing = d.suppliers.find((s) => s.id === form.id);
	const supplier = {
		...(existing || { id: newId("sup"), createdAt: nowIso() }),
		name,
		contact: trimmed(form.contact),
		phone: trimmed(form.phone),
		email: trimmed(form.email),
		address: trimmed(form.address),
		notes: trimmed(form.notes),
		active: form.active !== false,
	};
	await ctx.store.write((tx) => tx.put(T.suppliers, supplier));
	// orders keep the name they were raised with, so a rename shows on new documents only
	ctx.ui.notice(name + (existing ? " updated." : " added to the supplier list."));
	return supplier;
}

/** Save a purchase order as a draft, or submit it for approval. Only a draft (or a new order) can be changed. */
export async function savePurchaseOrder(ctx, form, submit = false) {
	const d = ctx.data();
	const existing = d.purchaseOrders.find((o) => o.id === form.id);
	if (existing && !poEditable(existing)) return void (await ctx.ui.alert(`${existing.number} is ${PO_STATUS[existing.status].toLowerCase()} and can no longer be changed.`));
	const error = poError(form);
	if (error) return void (await ctx.ui.alert(error));
	const supplier = d.suppliers.find((s) => s.id === form.supplierId);
	const lines = form.lines
		.filter((l) => trimmed(l.description))
		.map((l) => ({ itemId: l.itemId || "", description: trimmed(l.description), unit: trimmed(l.unit), qty: Number(l.qty), price: Number(l.price) }));
	const discountPct = Number(form.discountPct) || 0;
	// a tax from the Settings list gives the rate; "custom" (or a business with no taxes set up) uses the rate typed in
	const taxes = activeTaxes(d.settings);
	const listed = taxes.find((t) => t.id === form.taxId);
	if (form.taxId && form.taxId !== "custom" && !listed) return void (await ctx.ui.alert("That tax is no longer active. Choose another."));
	const taxPct = listed ? taxRate(listed.id, taxes) : taxes.length && !form.taxId ? 0 : Number(form.taxPct) || 0;
	const status = submit ? "submitted" : "draft";
	const po = {
		...(existing || { id: newId("po"), number: nextPoNumber(d.purchaseOrders), createdBy: ctx.session().userId || "", createdAt: nowIso(), history: [] }),
		supplierId: supplier.id,
		supplierName: supplier.name,
		status,
		orderDate: form.orderDate || today(),
		expectedDate: form.expectedDate || "",
		locationId: form.locationId || "",
		deliveryNote: trimmed(form.deliveryNote),
		notes: trimmed(form.notes),
		lines,
		discountPct,
		taxId: listed ? listed.id : "",
		taxName: listed ? listed.name : "",
		taxPct,
		...poTotals(lines, discountPct, taxPct),
	};
	if (submit || !existing) po.history = [...(po.history || []), entry(ctx, status)];
	await ctx.store.write((tx) => tx.put(T.purchaseOrders, po));
	log.info("purchase order saved", { number: po.number, status, total: po.total });
	ctx.ui.notice(submit ? `${po.number} submitted for approval.` : `${po.number} saved as a draft.`);
	return po;
}

/** Move an order to the next status. Approving or rejecting needs the approve permission, and so does cancelling an approved order. */
export async function setPurchaseStatus(ctx, id, status) {
	const d = ctx.data();
	const po = d.purchaseOrders.find((o) => o.id === id);
	if (!po) return;
	if (!PO_FLOW[po.status]?.includes(status)) return void (await ctx.ui.alert(`${po.number} is ${PO_STATUS[po.status].toLowerCase()}, so it cannot be ${PO_STATUS[status].toLowerCase()}.`));
	const needsApprover = status === "approved" || status === "rejected" || (status === "cancelled" && po.status === "approved");
	if (needsApprover && !can(ctx.session().user, "purchasing.approve", d.settings)) return void (await ctx.ui.alert("You do not have permission to approve, reject or cancel an approved purchase."));
	let note = "";
	if (status === "rejected" || status === "cancelled" || status === "received") {
		const verb = { rejected: "rejecting", cancelled: "cancelling", received: "closing as received (the rest will not be delivered)" }[status];
		const answer = await ctx.ui.prompt(`Reason for ${verb} ${po.number} (optional):`);
		if (answer === null || answer === undefined) return;
		note = trimmed(answer);
	}
	await ctx.store.write((tx) => tx.put(T.purchaseOrders, { ...po, status, history: [...(po.history || []), entry(ctx, status, note)] }));
	log.info("purchase order status changed", { number: po.number, from: po.status, to: status });
	ctx.ui.notice(`${po.number}: ${PO_STATUS[status].toLowerCase()}.`);
	return true;
}

const documentOptions = (d, po) => ({ business: d.settings.business || "", location: d.locations.find((l) => l.id === po.locationId)?.name || "" });

/** Print the purchase document, or save it as a PDF from the print window. */
export function printPurchaseOrder(ctx, id) {
	const d = ctx.data();
	const po = d.purchaseOrders.find((o) => o.id === id);
	if (po) printHtmlInFrame(purchaseOrderHtml(po, documentOptions(d, po)), po.number);
}

/** Open WhatsApp with the order for the supplier; false (with a message) when the supplier has no phone number. */
export async function sharePurchaseOrder(ctx, id) {
	const d = ctx.data();
	const po = d.purchaseOrders.find((o) => o.id === id);
	const phone = whatsappPhone(d.suppliers.find((s) => s.id === po?.supplierId)?.phone);
	if (!po) return;
	if (!phone) return void (await ctx.ui.alert("This supplier does not have a phone number. Add one in the supplier list, or print the document instead."));
	window.open("https://wa.me/" + phone + "?text=" + encodeURIComponent(purchaseOrderText(po, d.settings.business || "")), "_blank");
	return true;
}

/**
 * Record a delivery against an approved or partly received order. `form` is { receivedDate, notes, lines: [{ lineIndex, accepted, damaged,
 * rejected, excess, missing, remarks }] }. Accepted quantities go into stock at the order's delivery location, the order becomes partly
 * received or received, and the delivery is kept as a goods received note. Returns the note.
 */
export async function receiveGoods(ctx, poId, form) {
	const d = ctx.data();
	const s = ctx.session();
	const po = d.purchaseOrders.find((o) => o.id === poId);
	if (!po) return;
	if (!canReceive(po)) return void (await ctx.ui.alert(`${po.number} is ${PO_STATUS[po.status].toLowerCase()}, so goods cannot be received against it.`));
	const before = receivingProgress(po, d.goodsReceipts);
	const lines = form.lines.map((l) => ({ ...l, lineIndex: Number(l.lineIndex) }));
	const error = receiptError(lines, before);
	if (error) return void (await ctx.ui.alert(error));
	const number = nextGrnNumber(d.goodsReceipts);
	const loc = po.locationId || d.locations[0]?.id || "";
	const note = trimmed(form.notes);
	const kept = lines
		.filter((l) => ["accepted", "damaged", "rejected", "excess", "missing"].some((k) => Number(l[k]) > 0))
		.map((l) => {
			const src = po.lines[l.lineIndex];
			const q = (k) => Number(l[k]) || 0;
			return { lineIndex: l.lineIndex, itemId: src.itemId, description: src.description, unit: src.unit, ordered: src.qty, accepted: q("accepted"), damaged: q("damaged"), rejected: q("rejected"), excess: q("excess"), missing: q("missing"), remarks: trimmed(l.remarks) };
		});
	const receipt = {
		id: newId("grn"), number, purchaseOrderId: po.id, poNumber: po.number, supplierId: po.supplierId, supplierName: po.supplierName,
		receivedDate: form.receivedDate || today(), locationId: loc, lines: kept, notes: note, receivedBy: s.userId || "", createdAt: nowIso(),
	};
	const after = receivingProgress(po, [receipt, ...d.goodsReceipts]);
	const status = statusAfterReceiving(after);
	const stocked = new Map(); // inventory item id -> its row as the delivery changes it
	const moves = [];
	for (const l of kept) {
		const item = l.accepted > 0 && (stocked.get(l.itemId) || d.inventory.find((i) => i.id === l.itemId));
		if (!item) continue;
		const result = applyStockChange(item, l.accepted, loc);
		stocked.set(item.id, result.item);
		moves.push(movementRow(result.item, result.balance, l.accepted, "Stock received", `${number} · ${po.number} · ${po.supplierName}`, { ...s, locationId: loc }));
	}
	await ctx.store.write((tx) => {
		tx.put(T.goodsReceipts, receipt);
		tx.put(T.purchaseOrders, { ...po, status, history: [...(po.history || []), entry(ctx, status, number + (note ? " · " + note : ""))] });
		stocked.forEach((item) => tx.put(T.inventoryItems, item));
		moves.forEach((m) => tx.put(T.stockMovements, m));
	});
	log.info("goods received", { number, order: po.number, status, stockLines: moves.length });
	ctx.ui.notice(`${number} saved. ${po.number} is ${PO_STATUS[status].toLowerCase()}.`);
	return receipt;
}
