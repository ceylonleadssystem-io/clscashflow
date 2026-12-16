/**
 * Settings > Device Manager > Printers, in three sections: (1) printing settings for every device; (2) register printer configuration:
 * the POS devices (registers and order pads) of the chosen location and the chosen device's hardware (its Receipt printer, kitchen
 * printers that each serve a station, and the label printer of this browser); (3) the barcode scanner of this browser. USB printers
 * and scanners are connected from the device itself, because access belongs to the browser it was granted in.
 */
import { seenText } from "../../domain/deviceProfile";
import { useMemo, useState } from "react";
import { DetailDrawer, EmptyState, StatusBadge } from "../../components/settings/kit/entities";
import { PRINTER_MODELS, printerModelId } from "../../printers";
import { HELPER_DOWNLOADS } from "../../printers/xprinter/helperClient";
import { NumberRow, PageHeader, SectionCard, SelectRow, SettingRow, TextRow, ToggleRow } from "../../components/settings/kit/rows";
import { DEVICE_KINDS, KITCHEN_CONNECTIONS, LABEL_CONNECTIONS, MAX_COPIES, RECEIPT_CONNECTIONS, connectionLabel, devicesOf, isNetworkKind, labelConnection, networkError, printerError, printersOf, receiptPlan, seriesError, stationsWithoutPrinter } from "../../domain/devices";
import { kitchenStations } from "../../domain/kitchenStations";
import { chooseKitchenPrinter, usbSupported } from "../../services/printing/kitchenPrinters";
import { receiptPrinter } from "../../services/printing/receiptPrinter";
import { useData } from "../../store/DataProvider";
import { useFeature } from "../../store/FeatureProvider";
import { usePos } from "../../store/PosProvider";
import { HardwarePanel } from "../../components/settings/HardwarePanel";
import { PrintWhenCard } from "../../components/settings/PrintingExtras";
import { useUi } from "../../store/UiProvider";

const none = { value: "", label: "None" };
/** What "Add device" can add to a register or order pad. */
const HARDWARE = [
	{ value: "receipt", label: "Receipt printer" },
	{ value: "kitchen", label: "Kitchen printer" },
	{ value: "label", label: "Label printer" },
];

function HelperDownload({ what }) {
	return (
		<p className="muted" id="helper-download">
			Download the Ceylonry Print Helper:{" "}
			{HELPER_DOWNLOADS.map((d, i) => (
				<span key={d.id}>
					{i > 0 && " · "}
					<a href={d.url} rel="noreferrer" download>
						{d.label}
					</a>
				</span>
			))}
			. Install it on the computer the printer is used from; it then sits in the tray and starts when you sign in. {what}
		</p>
	);
}

const modelOptions = PRINTER_MODELS.map((m) => ({ value: m.id, label: m.label }));
const MODEL_HELP = "The make of this printer. Xprinter is the only model supported for now.";

/** Model and connection of this device's label printer. Saved with its own button, so calibration below uses what is saved. */
function LabelConnection({ settings, deviceId, onSave }) {
	const saved = labelConnection(settings, deviceId);
	const [draft, setDraft] = useState(saved);
	const [tried, setTried] = useState(false);
	const network = isNetworkKind(draft.kind);
	const wrong = network ? networkError(draft) : "";
	const changed = draft.kind !== saved.kind || draft.model !== saved.model || (network && (draft.host || "") !== (saved.host || ""));
	const set = (next) => setDraft((x) => ({ ...x, ...next }));
	const save = () => {
		setTried(true);
		if (!wrong) onSave({ ...settings.labelPrinters, [deviceId]: { model: draft.model, kind: draft.kind, ...(network ? { host: draft.host } : {}) } });
	};
	return (
		<>
			<SelectRow id="label-model" label="Printer model" help={MODEL_HELP} value={draft.model} options={modelOptions} onChange={(model) => set({ model })} />
			<SelectRow id="label-connection" label="Connection" value={draft.kind} options={LABEL_CONNECTIONS} onChange={(kind) => set({ kind })} />
			{network && (
				<>
					<TextRow id="label-host" label="Printer IP address" help="Shown on the printer's self-test page, for example 192.168.1.50." value={draft.host || ""} max={253} placeholder="192.168.1.50" onChange={(host) => set({ host: host.trim() })} error={tried ? wrong : ""} />
					<HelperDownload what="Network label printers print only while it is running." />
				</>
			)}
			{changed && (
				<button type="button" className="btn gold" id="save-label-printer" onClick={save}>
					Save connection
				</button>
			)}
		</>
	);
}

export function Printers() {
	const data = useData();
	const { settings, locations } = data;
	const { svc, locationId, deviceId } = usePos();
	const ui = useUi();
	const kdsOn = useFeature("checkout.kds");
	const usbReceipt = useFeature("hardware.usbPrinter");
	const labelOn = useFeature("hardware.labelPrinter");
	const scannerOn = useFeature("hardware.barcodeScanner");
	const stations = useMemo(() => kitchenStations(settings, kdsOn).filter((s) => s.type === "printer"), [settings, kdsOn]);
	// the device in use is always listed, also when it was first used at another location: otherwise another device is picked without notice
	const devices = devicesOf(settings).filter((x) => x.id === deviceId || devicesOf(settings, locationId).some((y) => y.id === x.id));
	const [picked, setPicked] = useState("");
	const [edit, setEdit] = useState(null);
	const [touched, setTouched] = useState(false);
	const [renaming, setRenaming] = useState(null);
	const current = devices.find((x) => x.id === picked) || devices.find((x) => x.id === deviceId) || devices[0];
	const mine = current?.id === deviceId;
	const printers = current ? printersOf(settings, current.id) : [];
	const gaps = stationsWithoutPrinter(settings, stations);
	const stationName = (id) => stations.find((s) => s.id === id)?.name || "";
	// a kitchen printer is named after its station
	const printerName = (p) => (p.role === "receipt" ? p.name : stationName(p.stationId) || p.name || "Kitchen printer");
	const locationName = (id) => locations.find((l) => l.id === id)?.name || "";

	const siblings = edit ? printers.filter((x) => x.id !== edit.id) : [];
	const isLabel = edit?.role === "label";
	const error = edit && !isLabel ? printerError({ ...edit, receiptCopies: edit.role === "receipt" ? Number(edit.receiptCopies) : 1 }, siblings, stations) : "";
	const close = () => (setEdit(null), setTouched(false));
	const patch = (next) => setEdit((x) => ({ ...x, ...next }));
	const setConn = (kind) => patch({ connection: isNetworkKind(kind) ? { kind, host: edit.connection.host || "" } : { kind } });
	const open = (p) => setEdit({ ...p, isNew: false });
	// Add device: the form starts on a type and shows that type's options. A device has one receipt printer, so choosing it opens that one.
	const blank = (role) => {
		if (role === "receipt") return { ...printers[0], isNew: false, adding: true };
		if (role === "label") return { role, adding: true };
		return { isNew: true, adding: true, id: "", deviceId: current.id, role: "kitchen", name: "", connection: { kind: "none" }, stationId: stations[0]?.id || "", receiptCopies: 1, printFromThisDevice: true, backupPrinterId: "", duplicateToPrinterId: "" };
	};
	const startAdd = (role) => (setTouched(false), setEdit(blank(role)));
	const save = async () => {
		setTouched(true);
		if (error) return;
		if (await svc.settings.saveDevicePrinter({ ...edit, id: edit.isNew ? "" : edit.id })) close();
	};

	// the receipt printer reuses the Receipt Printing connect flow and remembers the printer there too, so receipts print as before
	const connect = async () => {
		try {
			if (edit.role === "receipt") {
				receiptPrinter.onRemember = (usbPrinter) => svc.settings.patchSettings({ usbPrinter, printerType: "usb-direct", autoPrint: true });
				if (!(await receiptPrinter.connect())) return;
				const d = receiptPrinter.device;
				patch({ connection: { kind: "usb", usb: { vendorId: d.vendorId, productId: d.productId, serialNumber: d.serialNumber || "", productName: d.productName || "USB receipt printer" } } });
			} else {
				const usb = await chooseKitchenPrinter();
				if (usb) patch({ connection: { kind: "usb", usb } });
			}
		} catch (e) {
			await ui.alert("Could not connect the printer. " + (e.message || ""));
		}
	};
	const printTest = async (p) => {
		if (p.role === "receipt") return void (await svc.printing.printTestReceipt({ ...receiptPlan({ devicePrinters: [{ ...p, receiptCopies: Number(p.receiptCopies) || 1 }] }, p.deviceId), print: true }));
		const station = stations.find((s) => s.id === p.stationId);
		if (!station) return void (await ui.alert("Choose a station first."));
		await svc.printing.testStation({ ...station, printer: p.connection });
	};
	// one test at a time: a network printer can take a few seconds to answer
	const [testing, setTesting] = useState("");
	const test = async (p) => {
		setTesting(p.id || "new");
		try {
			await printTest(p);
		} catch (e) {
			await ui.alert("Test print failed. " + (e.message || ""));
		} finally {
			setTesting("");
		}
	};

	const connections = edit?.role === "receipt" ? RECEIPT_CONNECTIONS.filter((c) => c.value !== "usb" || usbReceipt) : KITCHEN_CONNECTIONS;
	const conn = edit?.connection || {};
	const addressWrong = isNetworkKind(conn.kind) ? networkError(conn) : "";
	const testBlocked = conn.kind === "none" || (conn.kind === "usb" && !conn.usb) || !!addressWrong;
	const linkChoices = (self) => [none, ...siblings.filter((x) => x.role === "kitchen" && x.id !== self).map((x) => ({ value: x.id, label: printerName(x) + " · " + connectionLabel(x) }))];

	return (
		<>
			<PageHeader
				title="Printers and scanners"
				description="Printing settings, the printers of each register or order pad, and the barcode scanner. A device without a setup keeps using Receipt Printing and the Stations page."
				note={locationId && locationId !== "all" ? "Devices at " + (locationName(locationId) || "this location") + "." : "Devices of every location."}
			/>

			<section className="sk-block" aria-labelledby="dm-printing">
				<h2 className="sk-block-title" id="dm-printing">1. Printing settings</h2>
				<PrintWhenCard />
			</section>

			<section className="sk-block" aria-labelledby="dm-hardware">
				<h2 className="sk-block-title" id="dm-hardware">2. Register printer configuration</h2>
				{!devices.length ? (
					<SectionCard>
						<EmptyState title="No devices yet">A register appears here the first time someone signs in to the POS on it.</EmptyState>
					</SectionCard>
				) : (
					<div className="sk-devices">
						<nav className="sk-device-list" aria-label="Devices">
							{devices.map((x) => (
								<button key={x.id} type="button" className={x.id === current.id ? "active" : ""} onClick={() => setPicked(x.id)} data-device={x.id}>
									<strong>{x.name}</strong>
									<span>{DEVICE_KINDS.find((k) => k.value === x.kind)?.label}{x.series ? " · Letter " + x.series : ""}{x.id === deviceId ? " · This device" : " · Seen " + seenText(x.lastSeen)}</span>
								</button>
							))}
						</nav>
						<div className="sk-device-main">
							<SectionCard
								title={current.name}
								description={(current.profile ? current.profile.label + " · " + current.profile.screen.replace("x", " × ") + ". " : "") + (mine ? "You are on this device, so you can connect and test its printers." : "To connect or test a printer, open the POS on " + current.name + ".")}
							>
								<div className="sk-list-line" style={{ padding: "8px 0" }}>
									<button type="button" className="btn out" onClick={() => setRenaming({ id: current.id, name: current.name, kind: current.kind, series: current.series })}>
										Name, type and receipt letter
									</button>
									{!mine && (
										<button type="button" className="btn danger" onClick={() => svc.settings.deleteDevice(current.id)}>
											Remove device
										</button>
									)}
									{devices.length > 1 && (
										<label className="sk-inline">
											<span className="muted">Same unit as another entry?</span>
											<select className="input" aria-label="Merge a duplicate entry with this device" value="" onChange={(e) => e.target.value && svc.settings.mergeDevices(e.target.value, current.id)}>
												<option value="">Merge with…</option>
												{devices.filter((x) => x.id !== current.id && x.id !== deviceId).map((x) => (
													<option key={x.id} value={x.id}>
														{x.name} · seen {seenText(x.lastSeen)}
													</option>
												))}
											</select>
										</label>
									)}
									{devices.length > 1 && (
										<label className="sk-inline">
											<span className="muted">Copy setup from</span>
											<select
												className="input"
												aria-label="Copy setup from another device"
												value=""
												onChange={(e) => e.target.value && svc.settings.copyDevicePrinters(e.target.value, current.id)}
											>
												<option value="">Choose a device</option>
												{devices.filter((x) => x.id !== current.id).map((x) => (
													<option key={x.id} value={x.id}>
														{x.name}
													</option>
												))}
											</select>
										</label>
									)}
								</div>
							</SectionCard>
							<SectionCard title="Hardware">
								<ul className="sk-list">
									{printers.map((p) => (
										<li key={p.id} className="sk-list-row" data-printer={p.id}>
											<div className="sk-list-main">
												<div className="sk-list-line">
													<strong>{printerName(p)}</strong>
													<span className="muted">
														{p.role === "receipt" ? "Receipts" : "Station: " + (stationName(p.stationId) || "none")} · {connectionLabel(p)}
														{p.role === "receipt" && p.receiptCopies > 1 ? " · " + p.receiptCopies + " copies" : ""}
													</span>
													{!p.printFromThisDevice && <span className="sk-badge">Log only</span>}
													{p.role === "receipt" && p.connection.kind === "usb" && mine && <StatusBadge status={receiptPrinter.connected ? "online" : "offline"} />}
												</div>
											</div>
											<span className="sk-list-actions">
												{mine && p.connection.kind !== "none" && (p.role === "receipt" || stationName(p.stationId)) && (
													<button type="button" className="btn gold" data-test-print={p.id} disabled={!!testing} aria-label={"Test print on " + printerName(p)} onClick={() => test(p)}>
														{testing === p.id ? "Printing…" : "Test print"}
													</button>
												)}
												<button type="button" className="btn out" onClick={() => open(p)}>
													Edit
												</button>
											</span>
										</li>
									))}
									{mine && labelOn && (
										<li className="sk-list-row" data-printer="label">
											<div className="sk-list-main">
												<div className="sk-list-line">
													<strong>Label printer</strong>
													<span className="muted">Barcode labels from this device{labelConnection(settings, deviceId).host ? " · " + labelConnection(settings, deviceId).host : ""}</span>
												</div>
											</div>
											<span className="sk-list-actions">
												<button type="button" className="btn out" id="edit-label-printer" onClick={() => setEdit({ role: "label" })}>
													Set up
												</button>
											</span>
										</li>
									)}
								</ul>
								<div className="sk-list-line" style={{ padding: "12px 0 4px" }}>
									<button type="button" className="btn gold" id="add-device" onClick={() => startAdd("receipt")}>
										Add device
									</button>
								</div>
							</SectionCard>
						</div>
					</div>
				)}
				{gaps.length > 0 && (
					<SectionCard title="Stations without a printer" description="Tickets for these stations stay in the Order Queue because no printer serves them.">
						<ul className="sk-list">
							{gaps.map((s) => (
								<li key={s.id} className="sk-list-row">
									{s.name}
								</li>
							))}
						</ul>
					</SectionCard>
				)}
			</section>

			<section className="sk-block" aria-labelledby="dm-scanner">
				<h2 className="sk-block-title" id="dm-scanner">3. Barcode scanner connection</h2>
				<SectionCard title="Barcode scanner" description="The scanner of the device you are using now. Access is remembered on this device only.">
					{scannerOn ? <HardwarePanel parts={["scanner"]} /> : <p className="muted">Barcode scanning is switched off for this business.</p>}
				</SectionCard>
			</section>

			<DetailDrawer
				open={!!edit}
				title={edit?.adding ? "Add device" : isLabel ? "Label printer" : printerName(edit || {})}
				wide
				subtitle={edit && current ? "On " + current.name : ""}
				onClose={close}
				footer={
					isLabel ? (
						<button type="button" className="btn gold" onClick={close}>
							Done
						</button>
					) : (
						<>
							{edit && !edit.isNew && settings.devicePrinters?.some((x) => x.id === edit.id) && (
								<button type="button" className="btn danger" style={{ marginRight: "auto" }} onClick={async () => (await svc.settings.deleteDevicePrinter(edit.id)) && close()}>
									{edit.role === "receipt" ? "Reset to default" : "Delete"}
								</button>
							)}
							<button type="button" className="btn out" onClick={close}>
								Cancel
							</button>
							<button type="button" className="btn gold" id="save-printer" onClick={save} disabled={edit?.role === "kitchen" && !stations.length}>
								Save
							</button>
						</>
					)
				}
			>
				{edit?.adding && <SelectRow id="device-hardware" label="Device type" value={edit.role} options={HARDWARE.filter((h) => h.value !== "label" || labelOn)} onChange={startAdd} />}
				{edit && !isLabel && !mine && (
					<p className="sk-error" role="note" id="other-device-note">
						You are setting up {current?.name}, which is not the device you are using. Receipts and tickets printed from this device will not use it.
					</p>
				)}
				{isLabel &&
					(mine ? (
						<>
							<LabelConnection settings={settings} deviceId={deviceId} onSave={(labelPrinters) => svc.settings.patchSettings({ labelPrinters })} />
							<HardwarePanel parts={["label"]} />
						</>
					) : (
						<p className="muted">A label printer is set up on the device itself. Open the POS on {current?.name}.</p>
					))}
				{edit?.role === "kitchen" && !stations.length && <p className="muted">Kitchen printers serve a station. Add a kitchen printer station on the Stations page first.</p>}
				{edit && !isLabel && !(edit.role === "kitchen" && !stations.length) && (
					<>
						{edit.role === "kitchen" && (
							<SelectRow id="printer-station" label="Station" help="The tickets this printer prints. Items are assigned to stations in the item form." value={edit.stationId} options={[{ value: "", label: "Choose a station" }, ...stations.map((s) => ({ value: s.id, label: s.name }))]} onChange={(stationId) => patch({ stationId })} error={touched && !edit.stationId ? "Choose the station this printer serves." : ""} />
						)}
						<SelectRow id="printer-model" label="Printer model" help={MODEL_HELP} value={printerModelId(edit.model)} options={modelOptions} onChange={(model) => patch({ model })} />
						<SelectRow id="printer-connection" label="Connection" value={conn.kind} options={connections} onChange={setConn} />
						{isNetworkKind(conn.kind) && (
							<>
								<TextRow id="printer-host" label="Printer IP address" help="Shown on the printer's self-test page, for example 192.168.1.50." value={conn.host || ""} max={253} placeholder="192.168.1.50" onChange={(host) => patch({ connection: { ...conn, host: host.trim() } })} error={touched ? addressWrong : ""} />
								<HelperDownload what={edit.role === "receipt" ? "When it is running, receipts print complete; otherwise they print as text only." : "When it is running, kitchen tickets print through it."} />
								{edit.role === "receipt" && (
									<ToggleRow id="printer-stored-logo" label="Print the logo stored in this printer" help="Support loads the business logo into the printer once. Switch this on after that, then press Test print." value={!!conn.storedLogo} onChange={(storedLogo) => patch({ connection: { ...conn, storedLogo } })} />
								)}
								<p className="muted" id="network-note">
									{conn.kind === "wifi" ? "Connect the Xprinter to the shop Wi-Fi" : "Plug the Xprinter into the router with a network cable"} and give it a fixed address. {edit.role === "receipt" ? "The POS prints straight to it; without the Ceylonry Print Helper receipts are text only, with the stored logo and no QR picture." : "The POS prints straight to it, through the Ceylonry Print Helper when it is running."} Press Test print, and choose Allow if the browser asks about devices on your local network. Use Chrome or Edge; on iPad and iPhone choose the System print dialog.
									{!addressWrong && (
										<>
											{" "}
											<a href={"http://" + conn.host + "/"} target="_blank" rel="noreferrer">
												Open the printer's page
											</a>
										</>
									)}
								</p>
							</>
						)}
						{edit.role === "receipt" && conn.kind === "default" && mine && usbReceipt && <HardwarePanel parts={["receipt"]} />}
						{conn.kind === "usb" && (
							<SettingRow label="USB printer" help={mine ? (usbSupported() ? "Choose the printer in the browser's list. Access is remembered on this device." : "USB printing is not available in this browser. Use Chrome on Android, Windows or macOS.") : "USB printers are connected on the device itself."} wide>
								<div className="sk-list-line">
									<button type="button" className="btn out" id="connect-printer" disabled={!mine || !usbSupported()} onClick={connect}>
										{conn.usb ? "Choose another printer" : "Connect printer"}
									</button>
									<span className={conn.usb ? "" : "muted"}>{conn.usb ? "✓ " + (conn.usb.productName || "USB printer") : "Not connected"}</span>
								</div>
							</SettingRow>
						)}
						{mine && (
							<SettingRow label="Test print" help="Prints a sample on this setup, so you can check it before saving." wide>
								<button type="button" className="btn out" id="test-print" disabled={testBlocked || !!testing} onClick={() => test(edit)}>
									{testing ? "Printing…" : "Test print"}
								</button>
							</SettingRow>
						)}
						{edit.role === "receipt" && (
							<NumberRow
								id="printer-copies"
								label="Receipt copies"
								help={conn.kind === "system" ? "Not used with the system print dialog: choose the number of copies in the dialog." : "How many copies print for each receipt."}
								value={edit.receiptCopies}
								min={1}
								max={MAX_COPIES}
								disabled={conn.kind === "system"}
								onChange={(receiptCopies) => patch({ receiptCopies })}
								error={touched && error.startsWith("Receipt copies") ? error : ""}
							/>
						)}
						<ToggleRow id="printer-print" label="Print from this device" help="Off keeps a record of each ticket or receipt but does not print it." value={edit.printFromThisDevice} onChange={(printFromThisDevice) => patch({ printFromThisDevice })} />
						{edit.role === "kitchen" && (
							<>
								<SelectRow id="printer-backup" label="Backup printer" help="If this printer fails, the ticket goes here." value={edit.backupPrinterId} options={linkChoices(edit.id)} onChange={(backupPrinterId) => patch({ backupPrinterId })} />
								<SelectRow id="printer-duplicate" label="Duplicate to" help="Also print a copy here, for example kitchen to expo." value={edit.duplicateToPrinterId} options={linkChoices(edit.id)} onChange={(duplicateToPrinterId) => patch({ duplicateToPrinterId })} />
							</>
						)}
						{touched && error && error !== addressWrong && !error.startsWith("Receipt copies") && !error.startsWith("Choose the station") && <p className="sk-error" role="alert">{error}</p>}
					</>
				)}
			</DetailDrawer>

			<DetailDrawer
				open={!!renaming}
				title="Device"
				onClose={() => setRenaming(null)}
				footer={
					<>
						<button type="button" className="btn out" onClick={() => setRenaming(null)}>
							Cancel
						</button>
						<button type="button" className="btn gold" id="save-device" onClick={async () => (await svc.settings.saveDevice(renaming)) && setRenaming(null)}>
							Save
						</button>
					</>
				}
			>
				{renaming && (
					<>
						<TextRow id="device-name" label="Name" help="For example Front counter or Patio order pad." value={renaming.name} max={40} autoFocus onChange={(name) => setRenaming((x) => ({ ...x, name }))} />
						<SelectRow id="device-kind" label="Type" value={renaming.kind} options={DEVICE_KINDS} onChange={(kind) => setRenaming((x) => ({ ...x, kind }))} />
						<TextRow id="device-series" label="Receipt letter" help="Set automatically, for example ORD-B-0125. Only one device has no letter." value={renaming.series} max={2} onChange={(v) => setRenaming((x) => ({ ...x, series: v.toUpperCase().replace(/[^A-Z]/g, "") }))} error={seriesError(settings, renaming)} />
					</>
				)}
			</DetailDrawer>
		</>
	);
}

export const DEVICE_COMPONENTS = { printers: Printers };
