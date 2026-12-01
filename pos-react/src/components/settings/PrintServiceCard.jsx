/**
 * Settings > Device Manager > Printers: where this device finds the Ceylonry Print Service, which prints on Xprinter Wireless and
 * Ethernet printers. Saved on this device only, because the address differs from device to device.
 */
import { useState } from "react";
import { SectionCard, TextRow } from "./kit/rows";
import { SERVICE_DOWNLOAD, checkService, cleanSettings, saveServiceSettings, serviceSettings, serviceUrlError } from "../../services/printing/printService";

export function PrintServiceCard() {
	const [form, setForm] = useState(serviceSettings);
	const [state, setState] = useState(null); // { ok, message }
	const [busy, setBusy] = useState(false);
	const set = (k) => (v) => (setState(null), setForm((f) => ({ ...f, [k]: v })));
	const urlWrong = serviceUrlError(form.url);
	const save = async () => {
		if (urlWrong || !form.key.trim()) return setState({ ok: false, message: urlWrong || "Enter the service key the print service shows." });
		setBusy(true);
		saveServiceSettings(form);
		try {
			const r = await checkService(cleanSettings(form));
			setState({ ok: true, message: "Saved. The print service is connected (version " + r.version + ")." });
		} catch (e) {
			setState({ ok: false, message: "Saved, but not connected. " + e.message });
		} finally {
			setBusy(false);
		}
	};
	return (
		<SectionCard title="Print service on this device" description="Needed only for Xprinter Wireless and Ethernet printers. One computer in the shop runs it.">
			<p className="muted">
				<a href={SERVICE_DOWNLOAD} download id="print-service-download">
					Download ceylonry-print.js
				</a>
				, install Node.js on the computer, then run <code>node ceylonry-print.js</code> (add <code>--lan</code> so that other devices can use it). It shows the address and key to enter here. Use Chrome or Edge; iPad and iPhone cannot use it.
			</p>
			<TextRow id="ps-url" label="Print service address" value={form.url} max={120} placeholder="http://127.0.0.1:9321" onChange={set("url")} />
			<TextRow id="ps-key" label="Service key" value={form.key} max={80} onChange={set("key")} />
			<div className="sk-list-line" style={{ padding: "8px 0" }}>
				<button type="button" className="btn gold" id="ps-save" disabled={busy} onClick={save}>
					{busy ? "Checking…" : "Save and check"}
				</button>
				<span role="status" className={state ? (state.ok ? "" : "sk-error") : "muted"}>
					{state?.message || ""}
				</span>
			</div>
		</SectionCard>
	);
}
