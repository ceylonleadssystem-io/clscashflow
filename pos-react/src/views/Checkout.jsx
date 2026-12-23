/**
 * Sales register page: product catalogue (search, categories, product grid) on the left and the current order
 * (lines and totals, with Quick Pay / Pay Now buttons that open the payment popups) on the right.
 */
import { useMemo, useState } from "react";
import { money } from "../domain/format";
import { nextOrderNumber } from "../domain/orders";
import { customerName } from "../domain/names";
import { categoryKey, subcategoriesFor, visibleProductCategories } from "../domain/catalog";
import { useBranchMenu } from "../hooks/useBranchMenu";
import { useAllowedCategories } from "../hooks/useMenuInEffect";
import { useData } from "../store/DataProvider";
import { useFeature } from "../store/FeatureProvider";
import { useCheckout } from "../store/CheckoutProvider";
import { useModals } from "../store/ModalsProvider";
import { usePos } from "../store/PosProvider";
import { CategoryRail } from "../components/checkout/CategoryRail";
import { ProductGrid } from "../components/checkout/ProductGrid";
import { CartLines } from "../components/checkout/CartLines";
import { PayPopup } from "../components/checkout/PayPopup";
import { ServiceChargeToggle } from "../components/checkout/ServiceChargeToggle";
import { CustomerSection, DiscountSection } from "../components/checkout/CheckoutFields";
import { Modal, ModalBody } from "../components/ui";

// Stroke icons (24px grid) for the order tool boxes.
const TOOL_ICONS = {
	discount: <><path d="M19 5 5 19" /><circle cx="7" cy="7" r="2.5" /><circle cx="17" cy="17" r="2.5" /></>,
	split: <><path d="M12 3v6M12 9 5 15M12 9l7 6" /><circle cx="5" cy="18" r="2.5" /><circle cx="19" cy="18" r="2.5" /></>,
	customer: <><circle cx="12" cy="8" r="4" /><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1" /></>,
	invoice: <><path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z" /></>,
	void: <><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 10v6M14 10v6" /></>,
};
const ToolBox = ({ icon, label, onClick, danger, disabled, id }) => (
	<button type="button" id={id} className={"order-tool" + (danger ? " danger" : "")} onClick={onClick} disabled={disabled}>
		<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
			{TOOL_ICONS[icon]}
		</svg>
		<span>{label}</span>
	</button>
);

/** Sales register: catalogue on the left, current order on the right. */
export function Checkout() {
	const data = useData();
	const c = useCheckout();
	const { kitchen, currentUser, can, deviceId } = usePos();
	const { openProduct } = useModals();
	const openOrders = useFeature("checkout.openOrders");
	const kitchenTickets = useFeature("checkout.kitchenTickets");
	const orderChannels = useFeature("checkout.orderChannels");
	const discounts = useFeature("checkout.discounts") && can("pos.discount");
	const splitBill = useFeature("checkout.splitBill");
	const customerLookup = useFeature("checkout.customerLookup");
	const [tool, setTool] = useState(null); // "discount" | "customer" | null
	const { settings } = data;
	// the Availability menu in effect narrows the categories (null = no menu applies, everything shows)
	const allowed = useAllowedCategories();
	// only the items sold at the signed-in branch
	const branchMenu = useBranchMenu();
	const categories = useMemo(
		() => ["All", ...visibleProductCategories(data.categories, branchMenu.products, data.subcategories, data.settings.userCategories || []).filter((name) => (!allowed || allowed.has(categoryKey(name))) && branchMenu.allowsCategory(name))].sort((a, b) => a.localeCompare(b)),
		[data.categories, branchMenu, data.subcategories, data.settings.userCategories, allowed],
	);
	const category = categories.includes(c.category) ? c.category : "All";
	const q = c.search.trim().toLowerCase();
	// Second chip row: the subcategories of the chosen category. Picking one shows only its items; with none picked
	// the category shows all its items. Searching looks through every item.
	const subsOn = useFeature("catalogue.subcategories");
	const subs = useMemo(() => (subsOn && category !== "All" ? subcategoriesFor(data.subcategories, category) : []), [subsOn, category, data.subcategories]);
	const [subPick, setSubPick] = useState("");
	const sub = subs.some((x) => x.name === subPick) ? subPick : "";
	const products = useMemo(
		() =>
			branchMenu.products.filter((p) => {
				if (q) return (String(p.name || "") + " " + String(p.code || "") + " " + String(p.category || "")).toLowerCase().includes(q);
				if (category !== "All" && p.category !== category) return false;
				if (category === "All" && allowed && !allowed.has(categoryKey(p.category))) return false;
				return !sub || p.subcategory === sub;
			}),
		[branchMenu.products, category, q, subs, sub, allowed],
	);
	const t = c.totals;
	const [payMode, setPayMode] = useState(null); // "quick" | "full" | null
	const rate = +settings.serviceChargeRate || 0;
	// Order details: a saved order keeps its number (it becomes the receipt number on payment), a new one gets the next.
	const saved = data.openOrders.find((o) => o.id === c.openOrderId && o.status === "open");
	const orderNo = saved?.orderNumber || nextOrderNumber(data, deviceId).number;
	const ref = c.orderReference.trim();
	const isTable = /^table\b/i.test(ref);
	const info = [
		[isTable ? "Table" : "Reference", ref ? (isTable ? ref.replace(/^table\s*/i, "") : ref) : "—"],
		["Order no.", orderNo],
		["Receipt no.", orderNo],
		kitchen && ["Channel", c.orderChannel],
		["Served by", currentUser?.name || "—"],
		["Customer", c.customerId ? customerName(data.customers, c.customerId) : "Walk-in"],
		saved && ["Opened", new Date(saved.openedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })],
		saved && kitchen && ["Kitchen", saved.kitchenSentAt ? "Sent" : "Not sent"],
	].filter(Boolean);

	return (
		<section className="view active" id="view-checkout">
			<div className="layout">
				<div className="panel">
					<div className="panel-head">
						<div className="checkout-business-brand" id="checkout-business-brand">
							{settings.logo && <img className="checkout-business-logo" id="checkout-business-logo" alt={settings.business + " logo"} src={settings.logo} />}
							<div className="checkout-business-copy">
								<strong id="checkout-business-name">{settings.business || "My Business"}</strong>
								<span>New Sale</span>
							</div>
						</div>
						<div className="tools">
							<input className="input" id="product-search" placeholder="Search products" value={c.search} onChange={(e) => c.setSearch(e.target.value)} />
							<button className="btn out" onClick={() => openProduct("")}>
								+ Product
							</button>
						</div>
					</div>
					<div className="category-rails">
					<CategoryRail categories={categories} active={category} onSelect={(name) => { setSubPick(""); c.setCategory(name); }} />
					{subs.length > 0 && (
						<CategoryRail
							id="subcategories"
							className="category-rail-sub"
							label={category + " subcategories"}
							prev="Previous subcategories"
							next="Next subcategories"
							categories={subs.map((x) => x.name)}
							active={sub}
							onSelect={(name) => setSubPick(name === sub ? "" : name)}
						/>
					)}
					</div>
					<ProductGrid products={products} />
				</div>
				<aside className="panel cart">
					<div className="panel-head">
						<div className="panel-title">Current Order</div>
						<div id="order-actions" className="tools">
							{openOrders && (
								<button className="btn out" id="save-order-btn" disabled={c.busy} onClick={() => c.saveOrder(false)}>
									Save Order
								</button>
							)}
							{kitchen && kitchenTickets && (
								<button className="btn gold" id="send-kitchen-btn" disabled={c.busy} onClick={() => c.saveOrder(true)}>
									Send to Kitchen
								</button>
							)}
							{kitchen && orderChannels && (
								// the order type is chosen here, before Quick Pay or Pay Now, so nobody has to open and cancel a payment to change it
								<select className="input" id="order-type-select" aria-label="Order type" value={c.orderChannel} onChange={(e) => c.pickOrderChannel(e.target.value)}>
									{(c.channels.includes(c.orderChannel) ? c.channels : [c.orderChannel, ...c.channels]).map((ch) => (
										<option key={ch} value={ch}>
											{ch}
										</option>
									))}
								</select>
							)}
						</div>
						<dl className="order-info" id="order-info">
							{info.map(([k, v]) => (
								<div key={k}>
									<dt>{k}</dt>
									<dd>{v}</dd>
								</div>
							))}
						</dl>
					</div>
					<CartLines />
					<div className="cart-foot">
						<div className="row">
							<span>Items</span>
							<span id="cart-count">{t.count}</span>
						</div>
						<div className="row subtotal-summary">
							<span>Subtotal</span>
							<span id="cart-subtotal">{money(t.subtotal)}</span>
						</div>
						<div className="row discount-summary" hidden={!t.discount}>
							<span>Discount</span>
							<span id="cart-discount">- {money(t.discount)}</span>
						</div>
						<div className="row service-charge-summary" hidden={!t.service}>
							<span id="cart-service-label">Service charge ({rate}%)</span>
							<span id="cart-service-charge">{money(t.service)}</span>
						</div>
						{(t.taxRows || []).map((r) => (
							<div className="row tax-summary" key={r.id}>
								<span>
									{r.name} ({r.rate}%)
								</span>
								<span>{money(r.amount)}</span>
							</div>
						))}
						<div className="row grand">
							<span>Total</span>
							<span id="cart-total">{money(t.total)}</span>
						</div>
						<div className="order-tools" id="order-tools">
							{discounts && <ToolBox id="tool-discount" icon="discount" label="Discount" disabled={!c.cart.length} onClick={() => setTool("discount")} />}
							{splitBill && <ToolBox id="tool-split" icon="split" label="Split Order" disabled={!c.cart.length} onClick={() => c.setSplitOpen(true)} />}
							{customerLookup && <ToolBox id="tool-customer" icon="customer" label="Customer" onClick={() => setTool("customer")} />}
							<ToolBox id="tool-invoice" icon="invoice" label="Print Invoice" disabled={!c.cart.length} onClick={() => c.printInvoice(orderNo)} />
							<ToolBox id="tool-void" icon="void" label="Void Order" danger disabled={!c.cart.length || c.busy} onClick={c.voidOrder} />
						</div>
						<div className="pay-actions">
							<button className="btn out" id="quick-pay-btn" type="button" onClick={() => setPayMode("quick")} disabled={!c.cart.length || c.busy}>
								Quick Pay
							</button>
							<button className="btn gold" id="pay-now-btn" type="button" onClick={() => setPayMode("full")} disabled={!c.cart.length || c.busy}>
								Pay Now<span className="complete-amount"> · {money(t.total)}</span>
							</button>
						</div>
						<ServiceChargeToggle />
					</div>
				</aside>
			</div>
			<Modal id="order-tool-modal" open={!!tool} title={tool === "discount" ? "Order Discount" : "Customer"} onClose={() => setTool(null)} footer={<button className="btn gold" onClick={() => setTool(null)}>Done</button>}>
				<ModalBody>{tool === "discount" ? <DiscountSection /> : <CustomerSection />}</ModalBody>
			</Modal>
			<PayPopup mode={payMode} onClose={() => setPayMode(null)} />
		</section>
	);
}
