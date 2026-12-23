/**
 * State and actions of the order being rung up: cart, discount, split bill, customer, payment, receipt options,
 * category/search, and the checkout actions (add items, complete sale, void, hold as open order, recall, rewards).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ONLINE_CHANNELS, ORDER_CHANNELS, STORAGE } from "../config/constants";
import { buildDiscount, reasonOf } from "../domain/discounts";
import { modifierSignature, addConfiguredLine, cartTotals, changeQty, EMPTY_DISCOUNT, productModifiers, serviceChargeAuto } from "../domain/cart";
import { productSizeGroup } from "../domain/catalog";
import { removalNeedsApproval } from "../domain/deleteApproval";
import { availableProductStock, cartQtyForProduct, hasSizedStock, recipeShortfall, shortfallMessage, stockSizeFor } from "../domain/inventory";
import { money, phoneKey } from "../domain/format";
import { resolveOptions } from "../domain/systemOptions";
import { serviceChargeSupported } from "../services/pos/common";
import { useData } from "./DataProvider";
import { useFeatures } from "./FeatureProvider";
import { useBranchMenu } from "../hooks/useBranchMenu";
import { usePos } from "./PosProvider";
import { useUi } from "./UiProvider";
import { createLogger } from "../utils/logger";

const log = createLogger("checkout");

/**
 * State of the order currently being rung up (cart, discount, split bill,
 * customer, payment, receipt options) plus the checkout actions.
 */
const CheckoutContext = createContext(null);

export function CheckoutProvider({ children }) {
	const data = useData();
	const { enabled } = useFeatures();
	const { svc, locationId, go, kitchen, can } = usePos();
	const branchMenu = useBranchMenu();
	const ui = useUi();

	const [cart, setCart] = useState([]);
	const [discount, setDiscount] = useState(EMPTY_DISCOUNT);
	const [payment, setPayment] = useState("Cash");
	const [splitPayments, setSplitPayments] = useState([]);
	const [customerId, setCustomerId] = useState("");
	const [phoneSearch, setPhoneSearch] = useState("");
	const [findNote, setFindNote] = useState({ text: "Search by mobile, add a new customer, or continue as a walk-in.", error: false, addPhone: "" });
	const [wantsEmail, setWantsEmail] = useState(false);
	const [receiptEmail, setReceiptEmail] = useState("");
	const [wantsWhatsApp, setWantsWhatsApp] = useState(false);
	const [printAfter, setPrintAfterState] = useState(() => localStorage.getItem(STORAGE.printSale) !== "false");
	const [cashTendered, setCashTendered] = useState("");
	const [orderReference, setOrderReference] = useState("");
	const [orderChannel, setOrderChannel] = useState(() => resolveOptions(data.settings, "orderEntry", locationId).defaultOrderType);
	const [platformOrderId, setPlatformOrderId] = useState("");
	const [openOrderId, setOpenOrderId] = useState("");
	const [category, setCategory] = useState("All");
	const [search, setSearch] = useState("");
	const [channelPicked, setChannelPicked] = useState(false); // the order type was chosen on this order (Order Entry: require order type)
	const [picker, setPicker] = useState(null); // { productId, lineKey }
	const [approval, setApproval] = useState(null); // { key, delta, line, removed }: a removal waiting for a manager
	const [stockApproval, setStockApproval] = useState(null); // { name, message, apply(approverName) }: an item short of stock waiting for a manager
	const [serviceOverride, setServiceOverride] = useState(null); // true / false = staff switched the service charge on / off for this order; null = follow the rules
	const [splitOpen, setSplitOpen] = useState(false);
	const [customerModal, setCustomerModal] = useState(null); // { id, phone, source }
	const busy = useRef(false);
	const [busyUi, setBusyUi] = useState(false);
	const doneCart = useRef(null); // the cart last paid, saved or voided: a late tap that still holds it does nothing
	/** Runs one order action at a time, so tapping Pay, Save or Send twice on a slow tablet does it once. `fn` calls the function it is given once the order is done. */
	const once = async (lines, fn) => {
		if (busy.current || (lines.length && doneCart.current === lines)) return false;
		busy.current = true;
		setBusyUi(true);
		try {
			return await fn(() => (doneCart.current = lines));
		} finally {
			busy.current = false;
			setBusyUi(false);
		}
	};

	const setPrintAfter = (v) => {
		localStorage.setItem(STORAGE.printSale, String(v));
		setPrintAfterState(v);
	};

	const settings = data.settings;
	// Settings > Service Charge: when a new order starts with the charge on (auto-apply, minimum total, order types, maximum charge)
	const serviceRules = useMemo(() => resolveOptions(settings, "serviceCharge", locationId), [settings, locationId]);
	const serviceSupported = !!enabled["checkout.serviceCharge"] && serviceChargeSupported(settings);
	const totals = useMemo(
		() => cartTotals(cart, enabled["checkout.discounts"] ? discount : EMPTY_DISCOUNT, settings, serviceSupported, orderChannel, { rules: serviceRules, override: serviceOverride }),
		[cart, discount, settings, enabled, orderChannel, serviceSupported, serviceRules, serviceOverride],
	);
	const serviceAvailable = serviceSupported && !!settings.serviceChargeEnabled; // the business has a service charge: the toggle under the pay buttons is offered
	const serviceAuto = serviceAvailable && serviceChargeAuto(cart, settings, serviceRules, orderChannel);
	const serviceOn = serviceAvailable && (serviceOverride ?? serviceAuto);

	// order channels configured in settings (kitchen presets only)
	const channels = useMemo(() => {
		const saved = settings.orderChannels;
		const list = Array.isArray(saved) && saved.length ? saved.filter((c) => ORDER_CHANNELS.includes(c)) : ORDER_CHANNELS;
		return list.length ? list : ORDER_CHANNELS;
	}, [settings.orderChannels]);
	// the order type new orders start with (Settings > System Options > Order Entry); the first channel when that one is switched off
	const defaultChannel = useMemo(() => {
		const wanted = resolveOptions(settings, "orderEntry", locationId).defaultOrderType;
		return channels.includes(wanted) ? wanted : channels[0];
	}, [settings, locationId, channels]);
	// an empty order that has not been started follows a changed default straight away
	useEffect(() => {
		if (!cart.length && !openOrderId) setOrderChannel(defaultChannel);
	}, [defaultChannel]); // eslint-disable-line react-hooks/exhaustive-deps
	useEffect(() => {
		if (!channels.includes(orderChannel) && !ONLINE_CHANNELS.includes(orderChannel)) setOrderChannel(defaultChannel); // an online order keeps its channel
	}, [channels, orderChannel, defaultChannel]);

	// a split that no longer matches the total is discarded (legacy behaviour)
	useEffect(() => {
		if (splitPayments.length && Math.abs(splitPayments.reduce((a, p) => a + p.amount, 0) - totals.total) > 0.01) setSplitPayments([]);
	}, [totals.total, splitPayments]);

	// ------------------------------------------------------------ cart ------
	/** Marks the line a manager let through at low stock, so the payment check does not stop it again. */
	const markOverride = (lines, key, by) => lines.map((l) => (l.key === key ? { ...l, stockOverride: by } : l));

	/**
	 * Why this cannot go on the order (short product stock or short ingredients), or "" when it can. `wanted` is how many of the item the
	 * order would then hold (apart from the line `exceptKey`); `more` is how many more it would use ingredients for (0 = no ingredient check).
	 */
	const stockBlock = useCallback(
		(product, size, exceptKey, wanted, more) => {
			if (enabled["checkout.stockGuard"] && enabled["inventory.productStock"]) {
				const available = availableProductStock(product, data.inventory, locationId, size || "");
				if (Number.isFinite(available) && cartQtyForProduct(cart, product.id, exceptKey, size) + wanted > available) return `${product.name} has only ${available} in stock.`;
			}
			if (more > 0 && enabled["inventory.recipes"]) {
				const short = recipeShortfall(product, cart, data.products, data.inventory, more);
				if (short) return shortfallMessage(product, short);
			}
			return "";
		},
		[cart, enabled, data.inventory, data.products, locationId],
	);

	/** Lets the action through when someone who may approve low stock has said yes; otherwise asks for a manager's PIN. */
	const needStockApproval = useCallback(
		async (product, message, apply) => {
			if (can("pos.stock.override")) {
				const approver = await svc.sales.stockOverride({ name: product.name, message });
				if (approver) apply(approver.name);
				return;
			}
			setStockApproval({ name: product.name, message, apply });
		},
		[can, svc],
	);

	const addConfigured = useCallback(
		(product, selections, lineKey = "") => {
			const requested = lineKey ? cart.find((l) => l.key === lineKey)?.qty || 1 : 1;
			const size = stockSizeFor(data.inventory, product.id, selections);
			const message = stockBlock(product, size, lineKey, requested, lineKey ? 0 : 1);
			const add = (by) => {
				setCart((c) => {
					const next = addConfiguredLine(c, product, selections, lineKey);
					return by ? markOverride(next, lineKey || product.id + "|" + modifierSignature(selections), by) : next;
				});
				setPicker(null);
			};
			if (message) {
				needStockApproval(product, message, add);
				return false;
			}
			setCart((c) => addConfiguredLine(c, product, selections, lineKey));
			return true;
		},
		[cart, data.inventory, stockBlock, needStockApproval],
	);

	const addProduct = useCallback(
		(id) => {
			const product = data.products.find((p) => p.id === id);
			if (!product) return;
			if (!branchMenu.allows(product)) return ui.notice(`${product.name} is not sold at this location.`);
			if (productModifiers(product, data.modifiers).length) return setPicker({ productId: id, lineKey: "" });
			addConfigured(product, []);
		},
		[data.products, data.modifiers, addConfigured, branchMenu, ui],
	);

	/**
	 * Barcode scan: adds the item without asking for modifiers. A size barcode ("<code>-M") adds it with that Size option,
	 * so the size shows on the receipt and in reports. A plain code of an item counted per size has to ask the size.
	 * Returns false when the item could not be added (stock guard).
	 */
	const addScanned = useCallback(
		(id, size = "") => {
			const product = data.products.find((p) => p.id === id);
			if (!product) return undefined;
			if (!branchMenu.allows(product)) return void ui.notice(`${product.name} is not sold at this location.`);
			const group = size ? productSizeGroup(product, data.modifiers) : null;
			const option = group?.options.find((o) => o.name === size);
			if (group && option)
				return addConfigured(product, [{ groupId: group.id, groupName: group.name, optionName: option.name, price: +option.price || 0 }]);
			if (hasSizedStock(data.inventory, product.id)) return void setPicker({ productId: id, lineKey: "" });
			return addConfigured(product, []);
		},
		[data.products, data.modifiers, data.inventory, addConfigured, branchMenu, ui],
	);

	const changeLineQty = useCallback(
		(key, delta) => {
			const line = cart.find((l) => l.key === key);
			if (line && delta > 0) {
				const product = data.products.find((p) => p.id === line.productId);
				const size = stockSizeFor(data.inventory, line.productId, line.modifiers);
				const message = stockBlock(product, size, key, line.qty + delta, delta);
				if (message) {
					needStockApproval(line, message, (by) => setCart((c) => markOverride(changeQty(c, key, delta), key, by)));
					return;
				}
			}
			// taking sent items off an order can need a manager (Menu Admin, Categories); people who hold the permission never do
			if (line && delta < 0 && !can("pos.void.item")) {
				const check = removalNeedsApproval(line, line.qty + delta, data.settings);
				if (check.needed) return void setApproval({ key, delta, line, removed: check.removed });
			}
			setCart((c) => changeQty(c, key, delta));
		},
		[cart, data, stockBlock, needStockApproval, can],
	);
	/** The manager's PIN for the pending removal: on success the quantity change goes through. */
	const approveRemoval = useCallback(
		async (pin) => {
			if (!approval) return false;
			const approver = await svc.sales.approveItemRemoval({ pin, line: approval.line, removed: approval.removed });
			if (!approver) return false;
			setCart((c) => changeQty(c, approval.key, approval.delta));
			setApproval(null);
			return true;
		},
		[approval, svc],
	);

	/** The manager's PIN for the pending low-stock item: on success the item goes on the order. */
	const approveStock = useCallback(
		async (pin) => {
			if (!stockApproval) return false;
			// a low-stock item asks the stock approval; another kind of approval brings its own check (e.g. removing a service charge)
			const approver = stockApproval.check ? await stockApproval.check(pin) : await svc.sales.stockOverride({ pin, name: stockApproval.name, message: stockApproval.message });
			if (!approver) return false;
			stockApproval.apply(approver.name);
			setStockApproval(null);
			return true;
		},
		[stockApproval, svc],
	);

	/** Staff switch the service charge on or off for this order. Switching off a charge that would otherwise apply needs someone who may remove it. */
	const setServiceCharge = useCallback(
		async (next) => {
			if (!serviceAvailable) return;
			if (next === false && serviceAuto) {
				const detail = `Service charge removed from an order of ${cart.length} line${cart.length === 1 ? "" : "s"} (${money(totals.subtotal)})`;
				if (can("pos.serviceCharge.toggle")) {
					if (await svc.sales.serviceChargeRemoval({ detail })) setServiceOverride(false);
					return;
				}
				setStockApproval({
					name: "Service charge",
					message: "Removing the service charge from this order needs a manager's approval.",
					okLabel: "Approve",
					note: "A manager or owner can approve it. The change is recorded.",
					check: (pin) => svc.sales.serviceChargeRemoval({ pin, detail }),
					apply: () => setServiceOverride(false),
				});
				return;
			}
			setServiceOverride(next === serviceAuto ? null : next); // back to what the rules say clears the choice, so the rules keep following the order
		},
		[serviceAvailable, serviceAuto, cart.length, totals.subtotal, can, svc],
	);

	const removeProductFromCart = useCallback((productId) => setCart((c) => c.filter((l) => l.productId !== productId)), []);

	const resetOrder = useCallback(() => {
		setCart([]);
		setDiscount(EMPTY_DISCOUNT);
		setSplitPayments([]);
		setOpenOrderId("");
		setOrderReference("");
		setPlatformOrderId("");
		setOrderChannel(defaultChannel || "Dine-in");
		setChannelPicked(false);
		setServiceOverride(null);
		setCashTendered("");
		setWantsEmail(false);
		setWantsWhatsApp(false);
		setReceiptEmail("");
	}, [defaultChannel]);

	// ------------------------------------------------------- customers ------
	const selectCustomer = useCallback(
		(id) => {
			setCustomerId(id);
			if (wantsEmail) setReceiptEmail(data.customers.find((c) => c.id === id)?.email || "");
		},
		[data.customers, wantsEmail],
	);

	const findCustomerByPhone = useCallback(() => {
		const key = phoneKey(phoneSearch.trim());
		if (key.length < 7) return setFindNote({ text: "Enter a valid phone number.", error: true, addPhone: "" });
		const customer = data.customers.find((c) => phoneKey(c.phone) === key);
		if (customer) {
			selectCustomer(customer.id);
			setFindNote({ text: "Customer found. This sale is now on their tab.", error: false, addPhone: "" });
		} else {
			setCustomerId("");
			setFindNote({ text: "No customer found.", error: true, addPhone: phoneSearch.trim() });
		}
	}, [phoneSearch, data.customers, selectCustomer]);

	const clearCustomer = useCallback(() => {
		setCustomerId("");
		setPhoneSearch("");
		setFindNote({ text: "Find a customer by phone, or leave as walk-in.", error: false, addPhone: "" });
		if (wantsEmail) setReceiptEmail("");
	}, [wantsEmail]);

	const onCustomerSaved = useCallback(
		(customer, source) => {
			if (source !== "checkout") return;
			setCustomerId(customer.id);
			setPhoneSearch(customer.phone);
			setFindNote({ text: "Customer added. This sale is now on their tab.", error: false, addPhone: "" });
		},
		[],
	);

	const toggleEmail = (on) => {
		setWantsEmail(on);
		setReceiptEmail(on ? data.customers.find((c) => c.id === customerId)?.email || "" : "");
	};

	// ------------------------------------------------------- discount -------
	/** Puts a configured reason (or a custom one) on the order; one that needs a manager waits for the approval. */
	const applyDiscount = useCallback(
		async (choice, type, value) => {
			const { discount: next, approval: needsApproval, error } = buildDiscount(choice, type, value);
			if (error) return void (await ui.alert(error));
			if (!needsApproval) return void setDiscount(next);
			const detail = `${next.reason}: ${next.type === "percent" ? next.value + "%" : money(next.value)} discount on an order of ${money(totals.subtotal)}`;
			const apply = (approvedBy) => setDiscount({ ...next, approvedBy });
			if (can("pos.discount.approve")) {
				const approver = await svc.sales.discountApproval({ detail });
				if (approver) apply(approver.name);
				return;
			}
			setStockApproval({
				name: "Discount",
				message: next.reason + " needs a manager's approval.",
				okLabel: "Approve",
				note: "A manager or owner can approve it. The approval is recorded.",
				check: (pin) => svc.sales.discountApproval({ pin, detail }),
				apply,
			});
		},
		[totals.subtotal, can, svc, ui],
	);
	const clearDiscount = () => setDiscount(EMPTY_DISCOUNT);
	/** CRM "10% reward" / birthday reward / membership: prefill the discount. */
	const prefillDiscount = useCallback((type, value) => {
		setDiscount({ type, value });
	}, []);

	// --------------------------------------------------------- actions ------
	const completeSale = useCallback(async () => {
		if (!cart.length) return;
		return once(cart, async (finished) => {
			if (kitchen && enabled["checkout.orderChannels"] && !channelPicked && !openOrderId && resolveOptions(data.settings, "orderEntry", locationId).requireOrderType) {
				await ui.alert("Choose the order type (Dine-in, Takeaway...) before taking payment.");
				return false;
			}
			try {
				const result = await svc.sales.completeSale({
					cart,
					discount,
					payment,
					splitPayments,
					customerId,
					wantsEmail,
					receiptEmail,
					wantsWhatsApp,
					printAfter: enabled["checkout.printReceipt"] ? printAfter : false,
					cashTendered,
					orderReference,
					orderChannel,
					platformOrderId,
					openOrderId,
					serviceOverride,
				});
				if (result?.needsSplit) return setSplitOpen(true);
				if (result?.sale) {
					log.info("order placed", { orderId: result.sale.id, lines: cart.length, payment });
					finished();
					resetOrder();
					if (result.printRequested) await svc.sales.printCompletedSale(result.sale);
					return true; // lets the Pay popups close only after the sale really went through
				}
				return false;
			} catch (e) {
				log.error("sale could not be completed", e);
				throw e;
			}
		});
	}, [cart, discount, payment, splitPayments, customerId, wantsEmail, receiptEmail, wantsWhatsApp, printAfter, cashTendered, orderReference, orderChannel, platformOrderId, openOrderId, serviceOverride, svc, enabled, resetOrder, kitchen, channelPicked, data.settings, locationId, ui]);

	const voidOrder = useCallback(
		() =>
			once(cart, async (finished) => {
				if (!(await svc.sales.voidCurrentOrder(cart))) return;
				log.info("current order cleared/voided", { lines: cart.length });
				finished();
				resetOrder();
			}),
		[svc, cart, resetOrder],
	);

	const saveOrder = useCallback(
		(sendKitchen) =>
			once(cart, async (finished) => {
				const order = await svc.sales.saveOpenOrder({
					cart,
					discount,
					customerId,
					reference: orderReference.trim(),
					orderChannel: kitchen || ONLINE_CHANNELS.includes(orderChannel) ? orderChannel : "Retail",
					platformOrderId: kitchen || ONLINE_CHANNELS.includes(orderChannel) ? platformOrderId.trim() : "",
					openOrderId,
					sendKitchen,
					serviceOverride,
				});
				if (order) {
					log.info(sendKitchen ? "order held and sent to kitchen" : "order held", { orderId: order.id });
					finished();
					resetOrder();
					go("orders", true);
				}
			}),
		[svc, cart, discount, customerId, orderReference, orderChannel, platformOrderId, openOrderId, serviceOverride, kitchen, resetOrder, go],
	);

	/** Prints the order as it stands as an invoice (no payment lines) to hand to the client; nothing is saved. */
	const printInvoice = useCallback(
		(orderNumber) => svc.sales.printInvoice({ cart, discount, customerId, orderChannel, serviceOverride, orderNumber }),
		[svc, cart, discount, customerId, orderChannel, serviceOverride],
	);

	const loadOpenOrder = useCallback(
		async (id) => {
			const order = data.openOrders.find((o) => o.id === id && o.status === "open");
			if (!order) return void (await ui.alert("This order is no longer open."));
			setOpenOrderId(id);
			setCart(JSON.parse(JSON.stringify(order.lines || [])));
			setDiscount({ type: order.discount?.type || "percent", value: order.discount?.value || 0, ...reasonOf(order.discount) });
			setCustomerId(order.customerId || "");
			setServiceOverride(order.serviceOverride ?? null);
			setOrderReference(order.orderReference || "");
			const online = ONLINE_CHANNELS.includes(order.orderChannel); // kept for any kind of business
			setOrderChannel(online || kitchen ? order.orderChannel || "Dine-in" : "Dine-in");
			setPlatformOrderId(online || kitchen ? order.platformOrderId || "" : "");
			if (online && (data.settings.thirdPartyPayments || []).some((t) => t.name === order.orderChannel && t.active !== false)) setPayment(order.orderChannel); // paid online: the payment type named after the store channel
			go("checkout");
			ui.notice("Open order " + order.orderNumber + " recalled. Complete payment when the guest is ready.");
		},
		[data.openOrders, data.settings, ui, go, kitchen],
	);

	/** Recalls an open order and opens the split dialog for it. */
	const splitOpenOrder = useCallback(
		async (id) => {
			if (!data.openOrders.some((o) => o.id === id && o.status === "open")) return;
			await loadOpenOrder(id);
			setSplitOpen(true);
		},
		[data.openOrders, loadOpenOrder],
	);

	const newOpenOrder = useCallback(() => {
		resetOrder();
		go("checkout");
	}, [resetOrder, go]);

	const applyReward = useCallback(
		(customer) => {
			go("checkout");
			setCustomerId(customer.id);
			setPhoneSearch(customer.phone || "");
			prefillDiscount("percent", 10);
			ui.notice("10% customer reward prepared for " + customer.name + ".");
		},
		[go, prefillDiscount, ui],
	);

	const value = {
		cart, setCart, discount, payment, setPayment, splitPayments, setSplitPayments, customerId, selectCustomer,
		phoneSearch, setPhoneSearch, findNote, findCustomerByPhone, clearCustomer, wantsEmail, toggleEmail, receiptEmail, setReceiptEmail,
		wantsWhatsApp, setWantsWhatsApp, printAfter, setPrintAfter, cashTendered, setCashTendered, orderReference, setOrderReference,
		orderChannel, setOrderChannel, pickOrderChannel: (v) => (setChannelPicked(true), setOrderChannel(v)), platformOrderId, setPlatformOrderId, openOrderId, category, setCategory, search, setSearch,
		picker, setPicker, approval, setApproval, approveRemoval, stockApproval, setStockApproval, approveStock, serviceAvailable, serviceOn, serviceRules, setServiceCharge, splitOpen, setSplitOpen, customerModal, setCustomerModal, totals, channels, busy: busyUi,
		addProduct, addScanned, addConfigured, changeLineQty, removeProductFromCart, resetOrder, applyDiscount, clearDiscount, prefillDiscount,
		completeSale, voidOrder, saveOrder, printInvoice, loadOpenOrder, splitOpenOrder, newOpenOrder, applyReward, onCustomerSaved,
	};
	return <CheckoutContext.Provider value={value}>{children}</CheckoutContext.Provider>;
}

export const useCheckout = () => useContext(CheckoutContext);
