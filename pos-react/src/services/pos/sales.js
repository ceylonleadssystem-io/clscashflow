/**
 * Sales actions: completeSale (validation, stock deduction, cash-shift totals, e-mail/WhatsApp/KOT follow-ups,
 * all in one database write), refunds and voids, permanent deletion, and open orders (save, resend to kitchen, void).
 */
import { T } from "../../db/tables";
import { ONLINE_CHANNELS } from "../../config/constants";
import { nowIso, isEmail, money, today, whatsappPhone } from "../../domain/format";
import { cartTotals, discountAmount, serviceChargeAmount } from "../../domain/cart";
import {
	applyReversal,
	currentCashShift,
	cashPortion,
	makeDiscountLine,
	makeServiceLine,
	makeTaxLine,
	refundableLines,
	selectedRefundLines,
	calculateRefundAmount,
	statusOf,
} from "../../domain/sales";
import { DELETED_ACTION, deletedDetails, findApprover } from "../../domain/salesLog";
import { can } from "../../domain/access";
import { resolveOptions } from "../../domain/systemOptions";
import { markSent } from "../../domain/deleteApproval";
import { availableProductStock, firstShortIngredient, saleStockNeeds, stockProblem, stockRowForLine } from "../../domain/inventory";
import { mergeOrders, nextOrderNumber } from "../../domain/orders";
import { sendOrderEmail } from "../platform.service";
import { orderEmailHtml, orderEmailSubject, orderEmailVariables } from "../printing/orderEmail";
import { applyStockChange, audit, kitchenMode, markDeleted, movementRow, newId, serviceChargeSupported, stamp } from "./common";
import { createLogger } from "../../utils/logger";
import { printKotForSale, printReceipt, queueKitchenTicket, shareReceiptWhatsApp } from "./printing";
import { isOwnerRole } from "../../config/roles";

const log = createLogger("sales");

/** Checkout completion, reversals (refund/void), open orders and sale deletion. */

const activeLocation = (ctx) => {
	const s = ctx.session();
	return s.locationId && s.locationId !== "all" ? ctx.data().locations.find((l) => l.id === s.locationId) : null;
};

const CLOSED_CHECK = "This check was already paid or closed, so nothing was changed. Clear it with Void Order and start a new order for anything else.";

/**
 * Completes the current order. All database changes (sale + lines, recipe and
 * product stock, cash-shift totals, open-order status, order sequence) are
 * committed in ONE WatermelonDB write; optional extras (e-mail, WhatsApp,
 * printing, kitchen ticket) follow after the sale is safely stored.
 *
 * @returns {Promise<object|null>} the stored sale, or null when validation failed
 */
export async function completeSale(ctx, input) {
	const d = ctx.data();
	const s = ctx.session();
	const f = ctx.features();
	const settings = d.settings;
	const cart = input.cart;
	if (!cart.length) return null;
	const discount = f["checkout.discounts"] ? input.discount : { type: "percent", value: 0 };
	const supported = f["checkout.serviceCharge"] && serviceChargeSupported(settings);
	// the same rules and per-order choice the checkout used, so the total here is the total the cashier saw
	const serviceOpts = { rules: resolveOptions(settings, "serviceCharge", s.locationId), override: input.serviceOverride };
	const totals = cartTotals(cart, discount, settings, supported, input.orderChannel, serviceOpts);
	const splits = f["checkout.splitBill"] ? input.splitPayments || [] : [];
	const register = currentCashShift(d.cashShifts, s.userId);
	const loc = activeLocation(ctx);
	const cashDue = f["checkout.cashTender"] ? cashPortion(input.payment, splits, totals.total) : 0;
	const given = Number(String(input.cashTendered ?? "").replace(/,/g, ""));

	// ---- guards, in the same order as the final legacy wrapper chain --------
	// a line a manager approved at low stock (see stockOverride) is not stopped again here
	const checked = cart.filter((l) => !l.stockOverride);
	if (f["checkout.stockGuard"] && f["inventory.productStock"]) {
		const issue = stockProblem(checked, d.products, d.inventory, s.locationId);
		if (issue) {
			const stock = availableProductStock(d.products.find((p) => p.id === issue.productId), d.inventory, s.locationId);
			await ctx.ui.alert(`${issue.name} has only ${stock} in stock. Reduce the quantity before completing the sale.`);
			return null;
		}
	}
	if (!loc) {
		await ctx.ui.alert("Choose a real POS location before completing checkout.");
		return null;
	}
	if (cashDue > 0) {
		if (String(input.cashTendered ?? "") === "") {
			await ctx.ui.alert("Enter the cash received or press Exact Cash.");
			return null;
		}
		if (!Number.isFinite(given) || given < cashDue - 0.005) {
			await ctx.ui.alert("Cash received is less than the amount due. " + money(cashDue - given) + " is still required.");
			return null;
		}
	}
	if (splits.length && splits.some((p) => p.paid !== true)) {
		await ctx.ui.alert("Take each split payment before completing the sale.");
		return { needsSplit: true };
	}
	if (splits.length && splits.some((p) => p.method === "Cash") && !register) {
		await ctx.ui.alert("Clock in to open your cash register before accepting the cash portion of this split bill.");
		return null;
	}
	const needs = saleStockNeeds(checked, d.products);
	const short = f["inventory.recipes"] ? firstShortIngredient(needs, d.inventory) : null;
	if (short) {
		await ctx.ui.alert(`Not enough ${short.i.name}. Required: ${short.qty} ${short.i.unit}; available: ${short.i.qty} ${short.i.unit}.`);
		return null;
	}
	const customer = d.customers.find((c) => c.id === input.customerId);
	if (!splits.length && input.payment === "Cash" && !register) {
		await ctx.ui.alert("Clock in to open your cash register before accepting cash.");
		return null;
	}
	if (input.wantsWhatsApp && !customer?.phone) {
		await ctx.ui.alert("Select or add a customer with a mobile number for WhatsApp receipts.");
		return null;
	}
	const email = (input.receiptEmail || "").trim();
	if (input.wantsEmail && !isEmail(email)) {
		await ctx.ui.alert("Enter a valid receipt email.");
		return null;
	}
	// a check is paid once: another tap, another device or an old copy of it on this screen must not charge it again
	const openOrder = input.openOrderId ? d.openOrders.find((o) => o.id === input.openOrderId) : null;
	if (input.openOrderId && openOrder?.status !== "open") {
		await ctx.ui.alert(CLOSED_CHECK);
		return null;
	}
	const before = openOrder && d.sales.find((x) => x.openOrderId === openOrder.id && statusOf(x) === "completed");
	if (before && !(await ctx.ui.confirm(`A payment of ${money(before.total)} was already taken for this check (${before.receipt}). Take another payment?`))) return null;
	// pre-open the WhatsApp tab synchronously so pop-up blockers allow it
	const waWindow = input.wantsWhatsApp ? window.open("about:blank", "_blank") : null;

	// ------------------------------------------------------------- build sale
	const serviceRate = Number(settings.serviceChargeRate) || 0;
	const serviceAmount = serviceChargeAmount(cart, discount, settings, supported, { ...serviceOpts, channel: input.orderChannel });
	const discountValue = discountAmount(cart, discount);
	const lines = JSON.parse(JSON.stringify(cart));
	if (serviceAmount) lines.push(makeServiceLine(serviceAmount, serviceRate));
	for (const row of totals.taxRows) lines.push(makeTaxLine(row));
	if (discountValue) lines.push(makeDiscountLine(discountValue));
	const total = lines.reduce((a, l) => a + l.price * l.qty, 0);
	const cost = lines.reduce((a, l) => a + (+l.cost || 0) * l.qty, 0);
	const next = nextOrderNumber(d, s.deviceId);
	const receipt = openOrder?.orderNumber || next.number;
	// digits only: the time, then random digits so two registers completing a sale at the same moment differ (the cloud keeps one sale per id)
	let id = Date.now() + String(Math.floor(Math.random() * 1000)).padStart(3, "0");
	while (d.sales.some((x) => x.id === id)) id = String(Number(id) + 1);
	const kitchen = kitchenMode(settings);
	const sale = stamp(
		{
			id,
			receipt,
			orderNumber: receipt,
			date: today(),
			createdAt: nowIso(),
			customerId: input.customerId || "",
			customerName: customer?.name || "",
			customerPhone: customer?.phone || "",
			payment: splits.length ? "Split" : input.payment,
			lines,
			total,
			cost,
			profit: total - cost,
			receiptEmail: input.wantsEmail ? email : "",
			staffId: s.userId,
			cashShiftId: register?.id || "",
			status: "completed",
			orderReference: input.orderReference || "",
			discount: { ...discount, amount: discountValue, subtotal: totals.subtotal },
			serviceCharge: { enabled: serviceAmount > 0, rate: serviceRate, amount: serviceAmount },
			orderChannel: ONLINE_CHANNELS.includes(input.orderChannel) ? input.orderChannel : kitchen && f["checkout.orderChannels"] ? input.orderChannel || "Dine-in" : "Retail",
			platformOrderId: kitchen || ONLINE_CHANNELS.includes(input.orderChannel) ? input.platformOrderId || "" : "",
			locationName: loc.name,
			committedAt: nowIso(),
			printRequested: !!input.printAfter,
			...(splits.length
				? {
						payments: splits.map((p) => ({ ...p })),
						cashAmount: splits.filter((p) => p.method === "Cash").reduce((a, p) => a + p.amount, 0),
					}
				: {}),
			...(cashDue > 0 ? { cashDue, cashTendered: given, changeGiven: Math.max(0, given - cashDue) } : {}),
			...(openOrder ? { openOrderId: openOrder.id } : {}),
		},
		s,
	);
	// businessId/locationId are stamped above; make sure location is explicit
	sale.locationId = loc.id;
	sale.businessId = s.businessId;

	const saved = await ctx.store.write(async (tx) => {
		// writes run one after the other, so this sees a payment that was committed a moment ago
		if (openOrder && (await tx.get(T.openOrders, openOrder.id))?.status !== "open") return false;
		const items = new Map(d.inventory.map((i) => [i.id, i]));
		const touched = new Set();
		const movements = [];
		// recipe usage
		if (f["inventory.recipes"]) {
			lines.forEach((line) => {
				const p = d.products.find((x) => x.id === line.productId);
				(line.recipe || p?.recipe || []).forEach((r) => {
					const item = items.get(r.itemId);
					if (!item) return;
					const used = r.qty * line.qty;
					const res = applyStockChange(item, -used, loc.id);
					items.set(item.id, res.item);
					touched.add(item.id);
					movements.push(movementRow(res.item, res.balance, -used, "Sale recipe usage", receipt, s));
					sale.inventoryDeducted = true;
				});
			});
		}
		// sellable product stock
		if (f["inventory.productStock"]) {
			lines
				.filter((l) => !l.isDiscount && !l.isServiceCharge)
				.forEach((line) => {
					const item = stockRowForLine([...items.values()], line);
					if (!item) return;
					const res = applyStockChange(item, -(Number(line.qty) || 0), loc.id);
					items.set(item.id, res.item);
					touched.add(item.id);
					movements.push(movementRow(res.item, res.balance, -(Number(line.qty) || 0), "Product sold", receipt, s));
					sale.productStockDeducted = true;
				});
		}
		touched.forEach((itemId) => tx.put(T.inventoryItems, items.get(itemId)));
		movements.forEach((m) => tx.put(T.stockMovements, m));
		tx.putSale(sale);
		if (!openOrder && !next.series) tx.setMeta("nextOrderSequence", next.seq + 1);
		if (cashDue > 0 && register)
			tx.put(T.cashShifts, {
				...register,
				cashTenderedTotal: (+register.cashTenderedTotal || 0) + given,
				changeGivenTotal: (+register.changeGivenTotal || 0) + Math.max(0, given - cashDue),
				netCashSales: (+register.netCashSales || 0) + cashDue,
			});
		if (openOrder)
			tx.put(T.openOrders, { ...openOrder, status: "paid", closedAt: nowIso(), saleId: id });
		tx.put(T.locationAudit, {
			id: "la" + Date.now() + Math.random(),
			businessId: s.businessId,
			userId: s.userId,
			locationId: loc.id,
			sessionId: s.sessionId,
			deviceId: s.deviceId,
			action: "checkout-completed",
			details: receipt + " · " + money(total),
			at: nowIso(),
		});
		return true;
	});
	if (!saved) {
		waWindow?.close();
		log.warn("payment stopped: the check was already closed", { receipt });
		await ctx.ui.alert(CLOSED_CHECK);
		return null;
	}

	log.info("sale completed", {
		receipt,
		total,
		payment: sale.payment,
		items: lines.filter((l) => !l.isDiscount && !l.isServiceCharge).length,
		location: loc.id,
		fromOpenOrder: !!openOrder,
	});
	let message = `Sale ${receipt} completed for ${money(total)}.`;
	if (cashDue > 0)
		message = `Sale ${receipt} completed. Cash received: ${money(given)} · Change to give: ${money(Math.max(0, given - cashDue))}.`;

	// ---- optional follow-ups (the sale is already committed) ----------------
	if (input.wantsEmail && f["checkout.emailReceipt"]) {
		try {
			await sendOrderEmail({
				to: email,
				subject: orderEmailSubject(sale, settings.business),
				html: orderEmailHtml(sale, { settings, customerName: customer?.name || "Customer" }),
				variables: orderEmailVariables(sale, { settings, customerName: customer?.name || "Customer" }),
				customerName: customer?.name || "Customer",
				settings,
			});
			await ctx.store.write((tx) => tx.putSale({ ...sale, receiptSentAt: nowIso() }));
			log.info("order email sent", { receipt });
			message += " Order e-mailed to " + email + ".";
		} catch (e) {
			// The sale is already committed; an e-mail failure must not undo or block it.
			log.warn("order email failed", e, { receipt });
			message += " Sale saved, but the order e-mail failed: " + e.message;
		}
	}
	ctx.ui.notice(message);
	if (input.wantsWhatsApp) await shareReceiptWhatsApp(ctx, sale, waWindow);
	if (kitchen && settings.autoPrintKot && !openOrder?.kitchenSentAt && f["checkout.kitchenTickets"])
		setTimeout(() => printKotForSale(ctx, sale), 300);
	return { sale, printRequested: !!input.printAfter };
}

/** Prints a just-completed sale after the UI state has been reset. */
export async function printCompletedSale(ctx, sale) {
	return printReceipt(ctx, sale);
}

// =========================================================== reversals ======
/**
 * Keeps the number of a deleted sale from being issued again. Not while another sale carries it: that sale holds the number already, and a
 * device on an older version removes every sale whose number is on this list (issue #273).
 */
async function retireReceipt(tx, sale, sales) {
	if (sale.receipt && !sales.some((x) => x.id !== sale.id && x.receipt === sale.receipt)) await markDeleted(tx, "saleReceipts", sale.receipt);
}

export async function reverseSale(ctx, { saleId, type, reason, refundType = "full", choices = {}, approverPin = "" }) {
	const d = ctx.data();
	const s = ctx.session();
	const f = ctx.features();
	const sale = d.sales.find((x) => x.id === saleId);
	const text = (reason || "").trim();
	if (!text) return void (await ctx.ui.alert("Enter a reason."));
	// people who hold the refund / void permission approve their own (owners and managers by default); anyone else needs the PIN of someone who does
	const key = type === "refund" ? "pos.refund" : "pos.void.order";
	let authorizedBy = s.userId;
	if (!can(s.user, key, d.settings)) {
		const approver = findApprover(d.users, approverPin, (u) => can(u, key, d.settings));
		if (!approver) return void (await ctx.ui.alert("Enter the PIN of a manager or owner to approve this."));
		authorizedBy = approver.id;
	}
	if (!sale || !["completed", "partially_refunded"].includes(statusOf(sale)))
		return void (await ctx.ui.alert("This sale has already been fully reversed."));
	const register = currentCashShift(d.cashShifts, s.userId);
	const isSplitCash = sale.payment === "Split" && (sale.payments || []).some((p) => p.method === "Cash");
	const bypassHistoricalCash = sale.payment === "Cash" && !register && isOwnerRole(s.user?.role);
	if (sale.payment === "Cash" && !register && !bypassHistoricalCash)
		return void (await ctx.ui.alert("Clock in to open your cash register before reversing a cash sale."));
	if (isSplitCash && !register)
		return void (await ctx.ui.alert("Clock in to open your cash register before refunding the cash portion of this split payment."));
	let refundLines = [];
	if (type === "refund") {
		refundLines = selectedRefundLines(sale, refundType, choices);
		if (!refundLines.length) return void (await ctx.ui.alert("Select at least one item to refund."));
		if (calculateRefundAmount(sale, refundType, refundLines) <= 0)
			return void (await ctx.ui.alert("There is no remaining amount to refund."));
	}
	const { sale: updated, restoredLines } = applyReversal(sale, {
		type,
		reason: text,
		userId: s.userId,
		authorizedBy,
		cashShiftId: bypassHistoricalCash ? "" : register?.id,
		refundType,
		refundLines,
	});
	const autoPurge = type === "void" && isOwnerRole(s.user?.role) && f["sales.permanentDelete"];
	await ctx.store.write(async (tx) => {
		// restore stock for recipes and sellable products by the reversed quantities
		const items = new Map(d.inventory.map((i) => [i.id, i]));
		const touched = new Set();
		const movements = [];
		restoredLines.forEach((ref) => {
			const line = sale.lines[ref.lineIndex];
			if (!line) return;
			const product = d.products.find((x) => x.id === line.productId);
			const reasonText = type === "void" ? "Sale reversed" : "Partial refund";
			if (sale.inventoryDeducted)
				(line.recipe || product?.recipe || []).forEach((r) => {
					const item = items.get(r.itemId);
					if (!item) return;
					const returned = r.qty * ref.qty;
					const res = applyStockChange(item, returned, sale.locationId || s.locationId);
					items.set(item.id, res.item);
					touched.add(item.id);
					movements.push(movementRow(res.item, res.balance, returned, reasonText, sale.receipt + " · " + text, s));
				});
			if (sale.productStockDeducted) {
				const item = stockRowForLine([...items.values()], line);
				if (item) {
					const res = applyStockChange(item, ref.qty, sale.locationId || s.locationId);
					items.set(item.id, res.item);
					touched.add(item.id);
					movements.push(movementRow(res.item, res.balance, ref.qty, reasonText === "Sale reversed" ? "Sale reversed" : "Partial refund", sale.receipt, s));
				}
			}
		});
		touched.forEach((itemId) => tx.put(T.inventoryItems, items.get(itemId)));
		movements.forEach((m) => tx.put(T.stockMovements, m));
		if (autoPurge) {
			// legacy behaviour: an owner/admin void permanently removes the sale everywhere
			await markDeleted(tx, "sales", sale.id);
			await retireReceipt(tx, sale, d.sales);
			tx.removeSale(sale.id);
			tx.put(T.supportAudit, {
				id: newId("sa"),
				at: nowIso(),
				action: DELETED_ACTION,
				details: deletedDetails({ receipt: sale.receipt, status: "voided", payment: sale.payment, total: sale.total, reason: text }),
				userId: s.userId,
				locationId: sale.locationId || s.locationId || "",
				sessionId: s.sessionId || "",
			});
		} else tx.putSale(updated);
	});
	log.info(type === "refund" ? "sale refunded" : "sale voided", {
		receipt: sale.receipt,
		type,
		refundType: type === "refund" ? refundType : undefined,
		total: sale.total,
		payment: sale.payment,
		items: restoredLines.length,
		role: s.user?.role,
		permanentlyDeleted: autoPurge,
	});
	ctx.ui.notice((type === "refund" ? "Refund" : "Void") + " recorded for " + sale.receipt + ".");
	return true;
}

export async function deleteSalePermanently(ctx, id, skipConfirm = false) {
	const s = ctx.session();
	const d = ctx.data();
	if (!isOwnerRole(s.user?.role))
		return void ctx.ui.notice("Only the owner or an admin can permanently delete sales.");
	const sale = d.sales.find((x) => String(x.id) === String(id));
	if (!sale) return void ctx.ui.notice("This sale has already been deleted.");
	const status = statusOf(sale);
	if (!["refunded", "voided"].includes(status)) return void (await ctx.ui.alert("Refund or void this sale before permanently deleting it."));
	if (!skipConfirm && !(await ctx.ui.confirm(`Permanently delete ${sale.receipt}? It will be removed from every synced device and cannot be restored.`))) return;
	await ctx.store.write(async (tx) => {
		await markDeleted(tx, "sales", sale.id);
		await retireReceipt(tx, sale, d.sales);
		tx.removeSale(sale.id);
		tx.put(T.supportAudit, {
			id: newId("sa"),
			at: nowIso(),
			action: DELETED_ACTION,
			details: deletedDetails({ receipt: sale.receipt, status, payment: sale.payment, total: sale.voidAmount ?? sale.originalTotal ?? sale.total, reason: sale.voidReason || sale.refundReason }),
			userId: s.userId,
			locationId: sale.locationId || s.locationId || "",
			sessionId: s.sessionId || "",
		});
	});
	log.warn("sale permanently deleted", { receipt: sale.receipt, status, role: s.user?.role });
	ctx.ui.notice(sale.receipt + " was permanently deleted from every synced device.");
}

// ============================================================ open orders ===
export async function voidCurrentOrder(ctx, cart) {
	if (!cart.length) return void ctx.ui.notice("The current order is already empty.");
	const s = ctx.session();
	await ctx.store.write((tx) =>
		tx.put(
			T.voidOrders,
			stamp(
				{
					id: newId("vo"),
					at: nowIso(),
					staffId: s.userId,
					lines: JSON.parse(JSON.stringify(cart)),
					total: cart.reduce((a, l) => a + l.price * l.qty, 0),
				},
				s,
			),
		),
	);
	log.info("current order voided", { items: cart.length });
	ctx.ui.notice("Current order voided.");
	return true;
}

/** Saves (or updates) an open order; optionally sends it to the kitchen. */
/**
 * Prints an invoice for an order that is not paid yet: the receipt layout without the payment lines, to hand to the client.
 * `input` is the cart (or open order lines) with its discount, customer, channel and service charge choice; nothing is saved
 * and no order number is used up (the next number shown is the one the sale gets).
 */
export async function printInvoice(ctx, input) {
	const d = ctx.data();
	const s = ctx.session();
	const f = ctx.features();
	const cart = input.cart || [];
	if (!cart.length) return void (await ctx.ui.alert("Add at least one item to the order first."));
	const discount = f["checkout.discounts"] ? input.discount : { type: "percent", value: 0 };
	const supported = f["checkout.serviceCharge"] && serviceChargeSupported(d.settings);
	const serviceOpts = { rules: resolveOptions(d.settings, "serviceCharge", s.locationId), override: input.serviceOverride };
	const totals = cartTotals(cart, discount, d.settings, supported, input.orderChannel, serviceOpts);
	const serviceAmount = serviceChargeAmount(cart, discount, d.settings, supported, { ...serviceOpts, channel: input.orderChannel });
	const discountValue = discountAmount(cart, discount);
	const lines = JSON.parse(JSON.stringify(cart));
	if (serviceAmount) lines.push(makeServiceLine(serviceAmount, Number(d.settings.serviceChargeRate) || 0));
	for (const row of totals.taxRows) lines.push(makeTaxLine(row));
	if (discountValue) lines.push(makeDiscountLine(discountValue));
	const customer = d.customers.find((c) => c.id === input.customerId);
	const invoice = {
		invoice: true,
		id: "invoice",
		receipt: input.orderNumber || nextOrderNumber(d, s.deviceId).number,
		date: today(),
		createdAt: nowIso(),
		customerName: customer?.name || "",
		lines,
		total: lines.reduce((a, l) => a + l.price * l.qty, 0),
		discount: { ...discount, amount: discountValue, subtotal: totals.subtotal },
		locationId: s.locationId === "all" ? "" : s.locationId,
	};
	return printReceipt(ctx, invoice);
}

export async function saveOpenOrder(ctx, input) {
	const d = ctx.data();
	const s = ctx.session();
	if (!input.cart.length) return void (await ctx.ui.alert("Add at least one item to the order."));
	if (input.sendKitchen && !kitchenMode(d.settings))
		return void (await ctx.ui.alert("Kitchen tickets are available only in Restaurant or Café / Bakery mode."));
	const now = nowIso();
	const existing = d.openOrders.find((o) => o.id === input.openOrderId);
	if (input.openOrderId && existing?.status !== "open") return void (await ctx.ui.alert(CLOSED_CHECK)); // saving an old copy must not reopen a paid table
	const next = nextOrderNumber(d, s.deviceId);
	const order = {
		...(existing || { id: newId("ord"), orderNumber: next.number, openedAt: now }),
		updatedAt: now,
		staffId: s.userId,
		customerId: input.customerId || "",
		orderReference: input.reference || (existing || {}).orderNumber || next.number,
		lines: JSON.parse(JSON.stringify(input.cart)),
		discount: { ...input.discount, amount: discountAmount(input.cart, input.discount) },
		status: "open",
		orderChannel: input.orderChannel,
		platformOrderId: input.platformOrderId,
		serviceOverride: input.serviceOverride ?? null, // staff switched the service charge on or off for this order (null = follow the rules)
	};
	if (input.sendKitchen) {
		order.lines = markSent(order.lines, now); // so taking a sent item off later can ask for a manager (Menu Admin, Categories)
		order.kitchenSentAt = now;
		order.kitchenSendCount = (order.kitchenSendCount || 0) + 1;
	}
	const stamped = stamp(order, s);
	const saved = await ctx.store.write(async (tx) => {
		if (existing && (await tx.get(T.openOrders, existing.id))?.status !== "open") return false;
		tx.put(T.openOrders, stamped);
		if (!existing && !next.series) tx.setMeta("nextOrderSequence", next.seq + 1);
		return true;
	});
	if (!saved) return void (await ctx.ui.alert(CLOSED_CHECK));
	log.info(existing ? "open order updated" : "open order saved", { order: stamped.orderNumber, items: input.cart.length, sentToKitchen: !!input.sendKitchen });
	if (input.sendKitchen) await queueKitchenTicket(ctx, { ...stamped, receipt: stamped.orderNumber });
	ctx.ui.notice(input.sendKitchen ? "Order sent to the kitchen." : "Open order saved.");
	return stamped;
}

export async function resendOpenOrder(ctx, id) {
	const d = ctx.data();
	if (!kitchenMode(d.settings)) return void ctx.ui.notice("Kitchen tickets are available for Restaurant and Café / Bakery presets.");
	const order = d.openOrders.find((o) => o.id === id && o.status === "open");
	if (!order) return;
	const sentAt = nowIso();
	const next = { ...order, lines: markSent(order.lines || [], sentAt), kitchenSentAt: sentAt, kitchenSendCount: (order.kitchenSendCount || 0) + 1 };
	await ctx.store.write((tx) => tx.put(T.openOrders, next));
	await queueKitchenTicket(ctx, next);
	ctx.ui.notice("Kitchen ticket sent for " + order.orderNumber + ".");
}

export async function voidOpenOrder(ctx, id) {
	const d = ctx.data();
	const s = ctx.session();
	const order = d.openOrders.find((o) => o.id === id && o.status === "open");
	if (!order) return;
	const reason = await ctx.ui.prompt("Reason for voiding this open order:");
	if (!reason) return;
	const saved = await ctx.store.write(async (tx) => {
		if ((await tx.get(T.openOrders, id))?.status !== "open") return false; // paid or closed while the reason was being typed
		tx.put(T.openOrders, { ...order, status: "voided", voidedAt: nowIso(), voidedBy: s.userId, voidReason: reason });
		return true;
	});
	if (!saved) return void (await ctx.ui.alert(order.orderNumber + " was already paid or closed."));
	log.info("open order voided", { order: order.orderNumber });
	ctx.ui.notice(order.orderNumber + " voided.");
}

/** Moves an open check to another reference (e.g. "Table 7"). */
export async function transferOpenOrder(ctx, id, reference) {
	const d = ctx.data();
	const order = d.openOrders.find((o) => o.id === id && o.status === "open");
	if (!order) return;
	await ctx.store.write((tx) => tx.put(T.openOrders, stamp({ ...order, orderReference: reference, updatedAt: nowIso() }, ctx.session())));
	log.info("open order moved", { order: order.orderNumber, to: reference });
	ctx.ui.notice(order.orderNumber + " moved to " + reference + ".");
}

/** Merges open order `fromId` into `intoId` (lines add up, the source is closed as merged). */
export async function mergeOpenOrders(ctx, fromId, intoId) {
	const d = ctx.data();
	const from = d.openOrders.find((o) => o.id === fromId && o.status === "open");
	const into = d.openOrders.find((o) => o.id === intoId && o.status === "open");
	if (!from || !into || from.id === into.id) return;
	const merged = mergeOrders(into, from);
	const s = ctx.session();
	await ctx.store.write((tx) => {
		tx.put(T.openOrders, stamp(merged.target, s));
		tx.put(T.openOrders, stamp(merged.source, s));
	});
	log.info("open orders merged", { from: from.orderNumber, into: into.orderNumber });
	ctx.ui.notice(from.orderNumber + " merged into " + into.orderNumber + ".");
}

export { refundableLines, whatsappPhone };

/**
 * A manager approves taking sent items off an order: checks the PIN against people who hold "Remove sent items without a manager",
 * writes an audit entry and returns the approver (null, with a message, when the PIN is wrong).
 */
export async function approveItemRemoval(ctx, { pin, line, removed }) {
	const d = ctx.data();
	const approver = findApprover(d.users, pin, (u) => can(u, "pos.void.item", d.settings));
	if (!approver) return void (await ctx.ui.alert("Enter the PIN of a manager or owner to take sent items off the order."));
	await ctx.store.write((tx) => audit(tx, ctx.session(), "sent-item-removed", `${line.name} x${removed} (already sent to the kitchen) · approved by ${approver.name}`, ctx.session().locationId === "all" ? "" : ctx.session().locationId));
	log.info("sent item removal approved", { item: line.name, removed, approver: approver.name });
	return approver;
}

/**
 * A manager lets an item go on the order although its stock or ingredients are short. Someone who holds the permission approves it
 * themselves (no PIN); otherwise the PIN of a manager or owner is needed. Writes an audit entry and returns the approver
 * (null, with a message, when there is none).
 */
export async function stockOverride(ctx, { pin, name, message }) {
	const d = ctx.data();
	const self = ctx.session().user;
	const approver = pin === undefined ? (can(self, "pos.stock.override", d.settings) ? self : null) : findApprover(d.users, pin, (u) => can(u, "pos.stock.override", d.settings));
	if (!approver) return void (await ctx.ui.alert("Enter the PIN of a manager or owner to sell this item while stock is low."));
	await ctx.store.write((tx) => audit(tx, ctx.session(), "stock-override", `${name} sold with low stock (${message}) · approved by ${approver.name}`, ctx.session().locationId === "all" ? "" : ctx.session().locationId));
	log.info("low stock sale approved", { item: name, approver: approver.name });
	return approver;
}

/**
 * Switching off a service charge that would otherwise apply to an order. Someone who holds "Remove the service charge from an order without a
 * manager" approves it themselves (no PIN); otherwise the PIN of someone who does is needed. Writes an audit entry and returns the approver
 * (null, with a message, when there is none).
 */
export async function serviceChargeRemoval(ctx, { pin, detail }) {
	const d = ctx.data();
	const self = ctx.session().user;
	const approver = pin === undefined ? (can(self, "pos.serviceCharge.toggle", d.settings) ? self : null) : findApprover(d.users, pin, (u) => can(u, "pos.serviceCharge.toggle", d.settings));
	if (!approver) return void (await ctx.ui.alert("Enter the PIN of a manager or owner to remove the service charge from this order."));
	await ctx.store.write((tx) => audit(tx, ctx.session(), "service-charge-removed", `${detail} · approved by ${approver.name}`, ctx.session().locationId === "all" ? "" : ctx.session().locationId));
	log.info("service charge removed from an order", { approver: approver.name });
	return approver;
}

/**
 * A discount reason that needs a manager. Someone who holds "Approve discounts that need a manager" approves it themselves (no PIN);
 * otherwise the PIN of someone who does is needed. Writes an audit entry and returns the approver (null, with a message, when there is none).
 */
export async function discountApproval(ctx, { pin, detail }) {
	const d = ctx.data();
	const self = ctx.session().user;
	const approver = pin === undefined ? (can(self, "pos.discount.approve", d.settings) ? self : null) : findApprover(d.users, pin, (u) => can(u, "pos.discount.approve", d.settings));
	if (!approver) return void (await ctx.ui.alert("Enter the PIN of a manager or owner to approve this discount."));
	await ctx.store.write((tx) => audit(tx, ctx.session(), "discount-approved", `${detail} · approved by ${approver.name}`, ctx.session().locationId === "all" ? "" : ctx.session().locationId));
	log.info("discount approved", { approver: approver.name });
	return approver;
}
