/**
 * Checkout cart list: the order lines with images, modifiers, quantity +/- buttons and an
 * "Edit modifiers" link, and custom add-ons when that feature is on. Scrolls to the newest line when one is added.
 */
import { useEffect, useRef, useState } from "react";
import { setLineAddons } from "../../domain/cart";
import { CustomAddonModal } from "../../modals/CustomAddonModal";
import { useFeature } from "../../store/FeatureProvider";
import { money } from "../../domain/format";
import { globalModifiersOf, modifierLabel } from "../../domain/menuAdmin";
import { resolveOptions } from "../../domain/systemOptions";
import { useData } from "../../store/DataProvider";
import { usePos } from "../../store/PosProvider";
import { useCheckout } from "../../store/CheckoutProvider";

/** Order lines with quantity controls. Scrolls to the newest line. */
export function CartLines() {
	const { cart, setCart, changeLineQty, setPicker } = useCheckout();
	const addonsOn = useFeature("checkout.customAddons");
	const [addon, setAddon] = useState(null); // { key, index } while the add-on dialog is open; index -1 = a new add-on
	const addonLine = addon && cart.find((l) => l.key === addon.key);
	const saveAddon = (value) => {
		const list = [...(addonLine.addons || [])];
		if (addon.index < 0) list.push(value);
		else list[addon.index] = value;
		setCart((c) => setLineAddons(c, addon.key, list));
		setAddon(null);
	};
	const removeAddon = (line, index) => setCart((c) => setLineAddons(c, line.key, (line.addons || []).filter((_, i) => i !== index)));
	const { settings } = useData();
	const { locationId } = usePos();
	// with global modifiers on, every line can take extras ("No onion"), not only items that have modifier groups
	const extras = resolveOptions(settings, "orderEntry", locationId).globalModifiers && globalModifiersOf(settings).length > 0;
	const ref = useRef(null);
	const last = useRef(0);
	useEffect(() => {
		if (cart.length > last.current) requestAnimationFrame(() => ref.current && (ref.current.scrollTop = ref.current.scrollHeight));
		last.current = cart.length;
	}, [cart.length]);
	return (
		<div className="cart-list" id="cart-list" ref={ref}>
			{cart.map((line) => (
				<div className="line" key={line.key}>
					{line.image ? <img className="cart-line-image" src={line.image} alt="" /> : <span className="cart-line-placeholder" aria-hidden="true">◇</span>}
					<div className="cart-line-copy">
						<strong>{line.name}</strong>
						{(line.modifiers || []).length > 0 && (
							<>
								<div className="line-modifiers">
									{line.modifiers.map((m, i) => (
										<span key={i}>
											{modifierLabel(m) + (m.price ? " (+" + money(m.price) + ")" : "")}
											{i < line.modifiers.length - 1 && <br />}
										</span>
									))}
								</div>
								<button className="line-edit" onClick={() => setPicker({ productId: line.productId, lineKey: line.key })}>
									Edit modifiers
								</button>
							</>
						)}
						{extras && !(line.modifiers || []).length && !line.isDiscount && (
							<button className="line-edit" onClick={() => setPicker({ productId: line.productId, lineKey: line.key })}>
								Add extras
							</button>
						)}
						{(line.addons || []).length > 0 && (
							<ul className="line-modifiers line-addons" aria-label={"Custom add-ons for " + line.name} style={{ listStyle: "none", margin: 0, padding: 0 }}>
								{line.addons.map((a, i) => (
									<li key={i} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
										<span>{"Add-on: " + a.name + " (+" + money(a.price) + ")"}</span>
										{addonsOn && (
											<>
												<button type="button" className="line-edit" onClick={() => setAddon({ key: line.key, index: i })} aria-label={"Edit add-on " + a.name}>
													Edit
												</button>
												<button type="button" className="line-edit" onClick={() => removeAddon(line, i)} aria-label={"Remove add-on " + a.name}>
													Remove
												</button>
											</>
										)}
									</li>
								))}
							</ul>
						)}
						{addonsOn && !line.isDiscount && !line.isServiceCharge && (
							<button type="button" className="line-edit" onClick={() => setAddon({ key: line.key, index: -1 })}>
								+ Custom add-on
							</button>
						)}
						<div className="muted">{money(line.price * line.qty)}</div>
					</div>
					<div className="qty">
						<button onClick={() => changeLineQty(line.key, -1)}>-</button>
						{line.qty}
						<button onClick={() => changeLineQty(line.key, 1)}>+</button>
					</div>
				</div>
			))}
			{!cart.length && <div className="empty">Select a product to begin.</div>}
			<CustomAddonModal open={!!addonLine} lineName={addonLine?.name} initial={addonLine && addon.index >= 0 ? addonLine.addons[addon.index] : null} onSave={saveAddon} onClose={() => setAddon(null)} />
		</div>
	);
}
