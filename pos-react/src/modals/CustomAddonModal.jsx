/**
 * Custom add-on dialog: the name and extra price staff type for one cart line (checkout.customAddons).
 */
import { useEffect, useState } from "react";
import { FieldError, Modal, ModalBody, NumberInput, focusFirstInvalid } from "../components/ui";
import { addonError } from "../domain/cart";

/** Add (`initial` null) or edit one add-on of `lineName`; `onSave({ name, price })` saves it. */
export function CustomAddonModal({ open, lineName, initial, onSave, onClose }) {
	const [f, setF] = useState({ name: "", price: "" });
	const [tried, setTried] = useState(false);
	useEffect(() => {
		if (!open) return;
		setF(initial ? { name: initial.name, price: String(initial.price) } : { name: "", price: "" });
		setTried(false);
	}, [open, initial]);
	if (!open) return null;
	const value = { name: f.name, price: f.price === "" ? NaN : Number(f.price) };
	const error = addonError(value);
	const nameErr = tried && !f.name.trim() ? error : "";
	const priceErr = tried && f.name.trim() ? error : "";
	const save = () => {
		if (error) return setTried(true), void focusFirstInvalid("custom-addon-modal");
		onSave(value);
	};
	return (
		<Modal
			id="custom-addon-modal"
			open
			title={initial ? "Edit custom add-on" : "Custom add-on"}
			subtitle={lineName}
			onClose={onClose}
			footer={
				<>
					<button className="btn out" type="button" onClick={onClose}>
						Cancel
					</button>
					<button className="btn" type="button" onClick={save}>
						{initial ? "Save add-on" : "Add to item"}
					</button>
				</>
			}
		>
			<ModalBody>
				<form className="form-grid" style={{ alignItems: "start" }} onSubmit={(e) => (e.preventDefault(), save())}>
					<div className="field">
						<label htmlFor="addon-name">Add-on name</label>
						<input className="input" id="addon-name" value={f.name} onChange={(e) => setF((v) => ({ ...v, name: e.target.value }))} maxLength={60} placeholder="Extra cheese" autoFocus aria-invalid={!!nameErr} aria-describedby="addon-name-err" />
						<FieldError id="addon-name-err" message={nameErr} />
					</div>
					<div className="field">
						<label htmlFor="addon-price">Extra price (each)</label>
						<NumberInput id="addon-price" value={f.price} onChange={(v) => setF((x) => ({ ...x, price: v }))} aria-invalid={!!priceErr} aria-describedby="addon-price-err" />
						<FieldError id="addon-price-err" message={priceErr} />
					</div>
					<button type="submit" hidden />
				</form>
			</ModalBody>
		</Modal>
	);
}
