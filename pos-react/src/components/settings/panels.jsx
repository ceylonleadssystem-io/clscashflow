/**
 * All Settings panels: business profile, locations, POS type, service charge, appearance theme,
 * text size and thickness, receipts and printing, customer feedback, billing, and plan and support.
 */
import { useEffect, useState } from "react";
import { BUSINESS_TYPE_OPTIONS, POS_TYPE_PRESETS } from "../../config/presets";
import { hasCapability } from "../../config/capabilities";
import { ORDER_CHANNELS, UI_THEMES } from "../../config/constants";
import { ADDITIONAL_FEATURES, planForSettings } from "../../config/plans";
import { env, isAppwrite } from "../../config/env";
import { money } from "../../domain/format";
import { Panel, Field, Switch } from "../ui";
import { FieldError } from "../ui/FieldError";
import { emailError } from "../../domain/validators";
import { businessTypeLocked } from "../../domain/businessType";
import { useData } from "../../store/DataProvider";
import { useFeature } from "../../store/FeatureProvider";
import { usePos } from "../../store/PosProvider";
import { useSession } from "../../store/SessionProvider";
import { openBankTransfer } from "../../services/platform.service";
import { onepayCall } from "../../services/onepay";
import { LocationEditorModal } from "../../modals/LocationEditorModal";
import { FONT_SIZES, FONT_WEIGHTS, useDisplayPrefs } from "../../hooks/useDisplayPrefs";
import { applyDark, resolveDark, storedDark } from "../../utils/theme";
import { subscriptionOf, usageOf } from "../../config/subscription";
import { ALWAYS_LIVE_KEY } from "../../services/cloud.service";
import { HardwarePanel } from "./HardwarePanel";
import { KitchenStations } from "./KitchenStations";
import { FULL_SETTINGS_ROLES } from "../../config/roles";

/** Individual Settings panels. Each takes the shared `form` state from Settings.jsx. */

export function BusinessProfilePanel({ form, set }) {
	const { svc } = usePos();
	const logoOn = useFeature("settings.businessLogo");
	const logo = useData().settings.logo;
	return (
		<Panel title="Business Profile" subtitle="Shown on customer receipts and internal printouts">
			<div className="modal-body">
				<div className="form-grid">
					<Field label="Business Name">
						<input className="input" id="set-business" value={form.business} onChange={set("business")} />
					</Field>
					<Field label="Business Email">
						<input className={"input" + (emailError(form.email) ? " invalid" : "")} id="set-email" type="email" value={form.email} onChange={set("email")} />
						<FieldError message={emailError(form.email)} />
					</Field>
					<Field label="Business Address" full>
						<textarea className="input" id="set-address" rows={2} value={form.address} onChange={set("address")} />
					</Field>
					{logoOn && (
						<Field label="Business Logo" full>
							<div className="image-preview" id="set-logo-preview" role="img" aria-label="Business logo preview">
								{logo ? <img src={logo} alt="Business logo" /> : "No logo selected"}
							</div>
							<div className="business-logo-actions">
								<label className="btn business-logo-choose" htmlFor="business-logo-file">
									Choose Logo
								</label>
								<button className="btn out business-logo-remove" type="button" onClick={svc.settings.removeBusinessLogo}>
									Remove
								</button>
							</div>
							<input
								className="input business-logo-file"
								id="business-logo-file"
								type="file"
								accept="image/*"
								onChange={(e) => {
									svc.settings.uploadBusinessLogo(e.target.files?.[0]);
									e.target.value = "";
								}}
							/>
							<span className="business-logo-help">PNG, JPG or WebP · transparent background recommended</span>
						</Field>
					)}
					{isAppwrite() && (
						<Field label="Image storage" full>
							<button className="btn out" id="move-images-to-cloud" type="button" onClick={svc.settings.moveImagesToCloud}>
								Move saved images to cloud storage
							</button>
							<span className="business-logo-help">New photos, the logo and the receipt QR are stored in cloud storage automatically. Use this once to move the ones saved earlier, so syncing stays fast.</span>
						</Field>
					)}
				</div>
			</div>
		</Panel>
	);
}

export function LocationsPanel() {
	const data = useData();
	const [editing, setEditing] = useState(null);
	return (
		<>
			<div className="panel" id="business-locations-panel">
				<div className="panel-head">
					<div>
						<div className="panel-title">Business Locations</div>
						<div className="muted">Branches are available for every business and POS type</div>
					</div>
					<button className="btn" type="button" onClick={() => setEditing("")}>
						+ Add Location
					</button>
				</div>
				<div className="modal-body">
					<div className="location-grid" id="business-location-list">
						{data.locations.map((loc) => (
							<div className={"location-card " + (loc.active === false ? "inactive" : "")} key={loc.id}>
								<div>
									<strong>{loc.name}</strong> <span className="badge">{loc.code || ""}</span>
									<div className="location-meta">
										{loc.address || "No address"}
										{loc.phone ? " · " + loc.phone : ""} · {loc.active === false ? "Inactive" : "Active"}
									</div>
								</div>
								<div className="tools">
									<button className="btn out" type="button" onClick={() => setEditing(loc.id)}>
										Edit
									</button>
								</div>
							</div>
						))}
					</div>
				</div>
			</div>
			<LocationEditorModal id={editing} open={editing !== null} onClose={() => setEditing(null)} />
		</>
	);
}

/** The business type: chosen once during setup (a button opens the setup), then read only; Ceylonry support can change it. */
export function PosTypePanel({ form, onApplyPreset }) {
	const settings = useData().settings;
	const locked = businessTypeLocked(settings);
	const preset = POS_TYPE_PRESETS[form.businessType] || POS_TYPE_PRESETS.other;
	const wizard = useFeature("settings.posSetupWizard");
	return (
		<Panel
			title="Business type"
			subtitle={locked ? "Set during setup" : "Choose it once, when you set up"}
			actions={
				!locked &&
				wizard && (
					<button className="btn gold" id="choose-business-type" onClick={onApplyPreset}>
						Set up my POS
					</button>
				)
			}
		>
			<div className="modal-body">
				<div className="field">
					<label>Business / POS type</label>
					<div id="set-business-type" style={{ fontWeight: 700 }}>
						{preset.label}
					</div>
				</div>
				<div className="plan-settings-note" id="business-type-note" style={{ marginTop: 8 }}>
					{preset.note} {locked ? "To change the business type, contact Ceylonry support." : ""}
				</div>
			</div>
		</Panel>
	);
}

export function ServiceChargePanel({ form, set }) {
	return (
		<div className="panel service-charge-settings" id="service-charge-settings">
			<div className="panel-head">
				<div>
					<div className="panel-title">Service Charge</div>
					<div className="muted">Optional percentage added to every bill for any business type</div>
				</div>
			</div>
			<div className="modal-body">
				<label className="service-charge-toggle">
					<input type="checkbox" id="set-service-charge-enabled" checked={form.serviceChargeEnabled} onChange={set("serviceChargeEnabled")} /> Add a service charge to bills
				</label>
				<div className="field" id="service-charge-rate-field" style={{ marginTop: 14, maxWidth: 280 }}>
					<label>Service charge percentage per bill</label>
					<div style={{ display: "grid", gridTemplateColumns: "1fr auto", alignItems: "center", gap: 8 }}>
						<input
							className="input"
							id="set-service-charge-rate"
							type="number"
							min="0"
							max="100"
							step="0.1"
							value={form.serviceChargeRate}
							disabled={!form.serviceChargeEnabled}
							onChange={set("serviceChargeRate")}
						/>
						<strong>%</strong>
					</div>
				</div>
				<div className="plan-settings-note" style={{ marginTop: 9 }}>
					The charge is calculated after any order discount and appears separately in the checkout total and receipt.
				</div>
			</div>
		</div>
	);
}

export function AppearancePanel() {
	const { svc } = usePos();
	const theme = useData().settings.uiTheme || "ceylonry";
	const dark = resolveDark(useData().settings.darkMode, storedDark());
	return (
		<div className="panel" id="pos-theme-settings">
			<div className="panel-head">
				<div>
					<div className="panel-title">Appearance</div>
					<div className="muted">Choose the colour theme used on this device and account.</div>
				</div>
			</div>
			<div className="modal-body">
				<div className="field full" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 12 }}>
					<div>
						<strong>Dark mode</strong>
						<div className="muted">Use a dark display on this account. Printed receipts stay light.</div>
					</div>
					<Switch
						checked={dark}
						label="Dark mode"
						onChange={(v) => {
							applyDark(v);
							svc.settings.patchSettings({ darkMode: v });
						}}
					/>
				</div>
				<div className="settings-theme-picker" role="group" aria-label="POS colour theme">
					{UI_THEMES.map((t) => (
						<button
							key={t.id}
							type="button"
							className={"settings-theme-option" + (theme === t.id ? " active" : "")}
							data-theme={t.id}
							aria-pressed={theme === t.id}
							style={{ "--swatch": t.color }}
							onClick={() => svc.settings.setTheme(t.id, t.label)}
						>
							<span className="theme-option-swatch" />
							<span>
								<strong>{t.label}</strong>
								<small>{t.note}</small>
							</span>
							<span className="theme-option-check">✓</span>
						</button>
					))}
				</div>
				<div className="plan-settings-note" style={{ marginTop: 10 }}>
					Your selection is saved automatically and restored when you return.
				</div>
			</div>
		</div>
	);
}

/** Text size and thickness for the signed-in user only; applied across the whole POS. */
export function DisplayPanel() {
	const [prefs, update] = useDisplayPrefs();
	const group = (label, options, current, key) => (
		<div className="field full">
			<label>{label}</label>
			<div className="settings-theme-picker" role="group" aria-label={label} style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
				{options.map((o) => (
					<button key={o.id} type="button" className={"settings-theme-option" + (current === o.id ? " active" : "")} aria-pressed={current === o.id} onClick={() => update({ [key]: o.id })}>
						<span>
							<strong>{o.label}</strong>
						</span>
						<span className="theme-option-check">✓</span>
					</button>
				))}
			</div>
		</div>
	);
	return (
		<div className="panel" id="pos-display-settings">
			<div className="panel-head">
				<div>
					<div className="panel-title">Text size &amp; thickness</div>
					<div className="muted">Applies only to your sign-in, on this device, across the whole POS.</div>
				</div>
			</div>
			<div className="modal-body">
				{group("Text size", FONT_SIZES, prefs.size, "size")}
				{group("Text thickness", FONT_WEIGHTS, prefs.weight, "weight")}
				<div className="plan-settings-note" style={{ marginTop: 10 }}>
					Saved automatically and restored when you sign in again.
				</div>
			</div>
		</div>
	);
}

/** Device-only switch: keep checking the cloud at full speed even when nobody touches this screen (kitchen display, order screen). */
export function LiveScreenPanel() {
	const [on, setOn] = useState(() => {
		try {
			return localStorage.getItem(ALWAYS_LIVE_KEY) === "1";
		} catch {
			return false;
		}
	});
	const change = (v) => {
		setOn(v);
		try {
			localStorage.setItem(ALWAYS_LIVE_KEY, v ? "1" : "0");
		} catch {
			// storage blocked: the switch applies after the next reload only if it can be saved
		}
	};
	return (
		<div className="panel" id="pos-live-screen-settings">
			<div className="panel-head">
				<div>
					<div className="panel-title">Always live screen</div>
					<div className="muted">Turn on for a kitchen display or order screen that nobody touches. New orders from other devices then appear within seconds, even when this screen is idle. Applies to this device only.</div>
				</div>
				<Switch checked={on} onChange={change} label="Always live screen" />
			</div>
		</div>
	);
}

export function PrintingPanel({ form, set, setForm }) {
	const { svc, kitchen, currentUser } = usePos();
	const data = useData();
	const socialsOn = useFeature("settings.receiptSocials");
	const channelsOn = useFeature("checkout.orderChannels");
	const tickets = useFeature("checkout.kitchenTickets");
	const fullSettings = FULL_SETTINGS_ROLES.includes(currentUser?.role);
	const foodService = hasCapability(form.businessType, "kitchen");
	const qr = data.settings.receiptSocialQr;
	const preview = ["instagram", "facebook", "tiktok", "website"].map((k) => form.socials[k]?.trim()).filter(Boolean).join(" · ");
	const toggleChannel = (name) =>
		setForm((f) => ({ ...f, orderChannels: f.orderChannels.includes(name) ? f.orderChannels.filter((c) => c !== name) : [...f.orderChannels, name] }));
	const setSocial = (key) => (e) => setForm((f) => ({ ...f, socials: { ...f.socials, [key]: e.target.value } }));
	return (
		<Panel title="Receipts & Printing" subtitle="Customer receipt and kitchen ticket settings">
			<div className="modal-body">
				{!fullSettings && (
					<div className="print-note">Printer connection settings are available to every staff user so checkout can recover quickly if a USB printer disconnects.</div>
				)}
				<div className="form-grid">
					<Field label="Receipt Printer">
						<select className="input" id="set-printer-type" value={form.printerType} onChange={set("printerType")}>
							<option value="system">System / Bluetooth paired printer</option>
							<option value="epson-network">Epson network printer</option>
							<option value="usb-direct">Direct USB ESC/POS printer (80 mm)</option>
						</select>
					</Field>
					<Field label="Epson Printer Address">
						<input className="input" id="set-printer-address" placeholder="IP address (optional)" value={form.printerAddress} onChange={set("printerAddress")} />
					</Field>
					<Field label="Receipt Footer">
						<input className="input" id="set-receipt-footer" placeholder="Thank you for your purchase" value={form.receiptFooter} onChange={set("receiptFooter")} />
					</Field>
				</div>
				<div className="channel-setting-grid print-toggles">
					<label>
						<input type="checkbox" id="set-auto-print" checked={form.autoPrint} onChange={set("autoPrint")} /> Print customer receipt after sale
					</label>
					{kitchen && tickets && (
						<label>
							<input type="checkbox" id="set-auto-kot" checked={form.autoPrintKot} onChange={set("autoPrintKot")} /> Print KOT after sale
						</label>
					)}
				</div>
				{kitchen && tickets && <KitchenStations form={form} setForm={setForm} />}
				<div className="tools" style={{ marginTop: 12 }}>
					<button className="btn out" type="button" onClick={svc.printing.printTestReceipt}>
						Print Test Receipt
					</button>
					{kitchen && tickets && (
						<button className="btn out" type="button" onClick={svc.printing.printTestKot}>
							Print Test KOT
						</button>
					)}
				</div>
				<div className="print-note">
					{foodService
						? "Bluetooth/USB printers must first be paired with the device. KOTs exclude prices and clearly show quantities and modifiers for preparation staff."
						: "Bluetooth/USB printers must first be paired with the device before printing customer receipts."}
				</div>
				{foodService && channelsOn && (
					<div id="order-channel-settings" className="plan-settings">
						<div className="label">Available checkout order types</div>
						<div className="channel-setting-grid">
							{ORDER_CHANNELS.map((c) => (
								<label key={c}>
									<input type="checkbox" data-order-channel={c} checked={form.orderChannels.includes(c)} onChange={() => toggleChannel(c)} /> {c}
								</label>
							))}
						</div>
						<div className="plan-settings-note">Only selected order types appear during checkout. Keep at least one enabled.</div>
					</div>
				)}
				{socialsOn && (
					<section id="receipt-social-settings" className="receipt-social-settings">
						<div className="label">Socials on receipt</div>
						<div className="plan-settings-note">Add any social handles or links. Upload the business social QR artwork to print it below every receipt.</div>
						<div className="form-grid" style={{ marginTop: 12 }}>
							<Field label="Instagram">
								<input className="input" id="set-social-instagram" placeholder="@your_business" value={form.socials.instagram} onChange={setSocial("instagram")} />
							</Field>
							<Field label="Facebook">
								<input className="input" id="set-social-facebook" placeholder="facebook.com/yourbusiness" value={form.socials.facebook} onChange={setSocial("facebook")} />
							</Field>
							<Field label="TikTok">
								<input className="input" id="set-social-tiktok" placeholder="@your_business" value={form.socials.tiktok} onChange={setSocial("tiktok")} />
							</Field>
							<Field label="Website">
								<input className="input" id="set-social-website" placeholder="https://yourbusiness.com" value={form.socials.website} onChange={setSocial("website")} />
							</Field>
							<Field label="Social QR artwork" full>
								<input
									className="input"
									id="set-social-qr-file"
									type="file"
									accept="image/png,image/jpeg,image/webp"
									onChange={(e) => {
										svc.settings.uploadSocialQr(e.target.files?.[0]);
										e.target.value = "";
									}}
								/>
								<button className="btn out" id="remove-social-qr" type="button" onClick={() => svc.settings.patchSettings({ receiptSocialQr: "" })}>
									Remove QR artwork
								</button>
							</Field>
						</div>
						<div className="receipt-social-preview">
							{qr && <img id="social-qr-preview" alt="Social QR preview" src={qr} />}
							<div>
								<strong>Receipt preview</strong>
								<div className="plan-settings-note" id="social-receipt-preview">
									{preview || "No social details added yet."}
								</div>
							</div>
						</div>
					</section>
				)}
				<HardwarePanel />
			</div>
		</Panel>
	);
}

export function FeedbackPanel({ form, set }) {
	return (
		<Panel title="Customer Feedback">
			<div className="modal-body">
				<div className="form-grid">
					<Field label="Feedback Link">
						<input className="input" id="set-feedback" placeholder="Google review or feedback form URL" value={form.feedbackLink} onChange={set("feedbackLink")} />
					</Field>
					<Field label="Feedback Delay (days)">
						<input className="input" id="set-delay" type="number" min="0" value={form.feedbackDelay} onChange={set("feedbackDelay")} />
					</Field>
				</div>
			</div>
		</Panel>
	);
}

export function BillingPanel() {
	const { billing, authKind, auth } = useSession();
	const [card, setCard] = useState({ enabled: false, subscribed: false, cancelAtPeriodEnd: false });
	const [cycle, setCycle] = useState("monthly");
	const [cardMsg, setCardMsg] = useState(() => (new URLSearchParams(location.search).get("card") === "done" ? "Card payment received. Your plan updates within a minute." : ""));
	const hasProfile = authKind === "appwrite" && !!billing.profile;
	useEffect(() => {
		if (!hasProfile) return undefined;
		let live = true;
		onepayCall(auth, { action: "status" }).then((r) => live && r.ok && setCard(r));
		return () => {
			live = false;
		};
	}, [auth, hasProfile]);
	if (!hasProfile) return null;
	const payByCard = async () => {
		setCardMsg("Opening the secure card page...");
		const r = await onepayCall(auth, { action: "checkout", cycle });
		if (r.ok && r.url) location.assign(r.url);
		else setCardMsg(r.message || "Could not start the card payment.");
	};
	const stopCard = async () => {
		const r = await onepayCall(auth, { action: "cancel" });
		setCardMsg(r.ok ? "Card renewals will stop at the end of this period." : r.message);
		if (r.ok) setCard((c) => ({ ...c, cancelAtPeriodEnd: true }));
	};
	const p = billing.profile;
	const paid = p.paid === true || ["active", "manual-paid", "receipt-submitted", "payment-submitted"].includes(String(p.subscriptionStatus || "").toLowerCase());
	const due = paid ? p.nextPaymentDue : p.trialEnd;
	return (
		<div id="settings-billing-widgets">
			<div id="cls-billing-widget" className="react-billing-widget panel">
				<div className="panel-head">
					<div>
						<div className="panel-title">Billing</div>
						<div className="muted">
							{paid ? "Your paid subscription is active." : "Your first payment becomes due when the 7-day trial ends."}
							{due ? " " + (paid ? "Next payment due: " : "Trial ends: ") + new Date(due).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" }) + "." : ""}
						</div>
					</div>
					<button className="btn gold" type="button" onClick={() => openBankTransfer(p)}>
						Pay by bank transfer
					</button>
				</div>
				{card.enabled && (
					<div className="modal-body" id="billing-card">
						<div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
							<select className="input" aria-label="Billing period" value={cycle} onChange={(e) => setCycle(e.target.value)} style={{ width: "auto" }}>
								<option value="monthly">Monthly</option>
								<option value="annual">Yearly</option>
							</select>
							<button className="btn gold" type="button" onClick={payByCard}>
								{card.subscribed ? "Change card or plan" : "Pay by card"}
							</button>
							{card.subscribed && !card.cancelAtPeriodEnd && (
								<button className="btn out" type="button" onClick={stopCard}>
									Stop card renewals
								</button>
							)}
						</div>
						<div className="muted" role="status" style={{ marginTop: 6 }}>
							{cardMsg || (card.subscribed ? (card.cancelAtPeriodEnd ? "Card renewals stop at the end of this period." : "Your card is charged automatically each period.") : "Your card is charged automatically each period, and you can stop at any time. Card details are entered on OnePay's secure page.")}
						</div>
					</div>
				)}
				<div className="modal-body">
					<div className="plan-settings-note billing-settings-note">
						Monthly renewals show the next monthly due date. Annual renewals show the next yearly due date. Warnings begin three days before payment is due; the due date has a one-day grace period before access pauses.
					</div>
				</div>
			</div>
		</div>
	);
}

export function PlanSupportPanel({ form, set, onRegenerate }) {
	const { svc, currentUser, setWelcomeUser } = usePos();
	const data = useData();
	const supportOn = useFeature("settings.supportAccess");
	const s = data.settings;
	const [enabled, setEnabled] = [form.supportEnabled, (v) => set("supportEnabled")({ target: { type: "checkbox", checked: v } })];
	const plan = planForSettings(s);
	const sub = subscriptionOf(s);
	const usage = usageOf(sub, data.users, data.locations);
	const expires = s.supportCodeExpiresAt;
	return (
		<Panel title="Plan & Support">
			<div className="modal-body">
				<div className="plan-settings">
					<div className="plan-settings-head">
						<div>
							<div className="label">{plan.name}</div>
							<div className="plan-settings-price">
								LKR {plan.price.toLocaleString()} {plan.term}
							</div>
						</div>
						<div className="plan-settings-note">
							{plan.features[0]}.
							<br />
							{ADDITIONAL_FEATURES.freeCount} additional features free, then LKR {ADDITIONAL_FEATURES.pricePerFeature.toLocaleString()} per feature.
						</div>
					</div>
					<button className="btn out" type="button" style={{ marginTop: 10 }} onClick={() => setWelcomeUser({ id: currentUser?.id, name: currentUser?.name, firstTime: false, plansOnly: true })}>
						View plans & pricing
					</button>
				</div>
				{sub && (
					<div className="plan-settings" id="plan-constraints" style={{ marginTop: 12 }}>
						<div className="label">Your plan limits{sub.name ? " · " + sub.name : ""}</div>
						<ul className="muted" style={{ margin: "8px 0 0", paddingLeft: 18 }}>
							<li>Users: {usage.users} of {sub.maxUsers == null ? "unlimited" : sub.maxUsers} active</li>
							<li>Locations: {usage.locations} of {sub.maxLocations == null ? "unlimited" : sub.maxLocations} active</li>
							{(sub.custom || []).map((c) => (
								<li key={c.label}>{c.label}: {c.value}</li>
							))}
						</ul>
					</div>
				)}
			</div>
		</Panel>
	);
}

