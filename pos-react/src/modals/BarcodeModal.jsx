/**
 * Product Barcode Labels dialog (30 x 20, 38 x 25, 50 x 25 or 60 x 40 mm): previews the label, sets the number of copies and prints
 * through the USB label printer or the browser (Android Print). Makes sure the product has a clean scannable code first.
 */
import { useEffect, useState } from "react";
import { Modal, ModalBody } from "../components/ui";
import { cleanBarcode, sizedBarcode, uniqueBarcode } from "../services/printing/barcode";
import { labelTarget } from "../domain/devices";
import { productSizeGroup } from "../domain/catalog";
import { productSizeItem, productStockItem } from "../domain/inventory";
import { barcodeLabelCopy, barcodeLabelsHtml, downloadLabelPng, labelPrinter, resolveLabelStock } from "../services/printing/labelPrinter";
import { LabelStockPicker } from "../components/settings/LabelStockPicker";
import { printHtmlInFrame } from "../services/printing/printDocument";
import { useData } from "../store/DataProvider";
import { useFeature } from "../store/FeatureProvider";
import { useModals } from "../store/ModalsProvider";
import { usePos } from "../store/PosProvider";
import { useUi } from "../store/UiProvider";
import { T } from "../db/tables";

/** Product Barcode Labels: USB label printer or browser print. Items with a Size modifier group print labels per size. */
export function BarcodeModalHost() {
	const { barcodeProductId, closeBarcode } = useModals();
	const data = useData();
	const { ctx, deviceId } = usePos();
	const ui = useUi();
	const usbLabels = useFeature("hardware.labelPrinter");
	const [copies, setCopies] = useState(1);
	const [sizeCopies, setSizeCopies] = useState({}); // size name -> number of labels (items with a Size modifier group)
	const [status, setStatus] = useState(labelPrinter.status);
	const product = data.products.find((p) => p.id === barcodeProductId);

	useEffect(() => labelPrinter.subscribe(setStatus), []);
	useEffect(() => setSizeCopies({}), [barcodeProductId]);
	// make sure the product has a scannable code and persist the cleaned value
	useEffect(() => {
		if (!product) return;
		const code = cleanBarcode(product.code || uniqueBarcode(data.products.map((p) => p.code)));
		if (code !== product.code) ctx.store.write((tx) => tx.put(T.products, { ...product, code }));
		labelPrinter.restore(data.settings.barcodePrinter || {});
		// eslint-disable-next-line react-hooks/exhaustive-deps
	}, [barcodeProductId]);
	if (!product) return null;
	// the stock number (SKU) of the item, and of each size when the sizes are stocked separately; printed under the barcode when there is one
	const stockSku = productStockItem(data.inventory, product.id)?.sku || "";
	const sizeNames = (productSizeGroup(product, data.modifiers)?.options || []).map((o) => o.name);
	const skuBySize = Object.fromEntries(sizeNames.map((sz) => [sz, productSizeItem(data.inventory, product.id, sz)?.sku || stockSku]));
	const safe = { ...product, code: cleanBarcode(product.code || ""), sku: stockSku, skuBySize };
	const labelOf = (run) => ({ ...safe, code: sizedBarcode(safe.code, run.sizeLabel), sizeLabel: run.sizeLabel, sku: safe.skuBySize[run.sizeLabel] ?? safe.sku });
	const n = Math.max(1, Math.min(100, Number(copies) || 1));
	// The item's Size group gives the label sizes; each size prints its own barcode ("<item code>-<size>") so a scan knows the size.
	const sizeGroup = productSizeGroup(product, data.modifiers);
	const sizes = sizeGroup ? (sizeGroup.options || []).map((o) => o.name) : [];
	const clamp = (v) => Math.max(0, Math.min(100, Math.floor(Number(v) || 0)));
	const runs = sizes.length ? sizes.map((sizeLabel) => ({ sizeLabel, copies: clamp(sizeCopies[sizeLabel]) })).filter((r) => r.copies > 0) : [{ sizeLabel: "", copies: n }];
	const total = runs.reduce((a, r) => a + r.copies, 0);
	const stock = resolveLabelStock(data.settings.labelStock);
	const size = [String(stock.width), String(stock.height)];

	const target = labelTarget(data.settings, deviceId);
	const host = target.network?.host;

	const printBrowser = async () => {
		if (!total) return void (await ui.alert("Enter how many labels to print for at least one size."));
		printHtmlInFrame(barcodeLabelsHtml(safe, runs, size), "Barcode label print job");
		closeBarcode();
		ui.notice(`${total} barcode label${total === 1 ? "" : "s"} sent to the browser print dialog. Choose the barcode printer there.`);
	};
	const printUsb = async () => {
		if (!total) return void (await ui.alert("Enter how many labels to print for at least one size."));
		try {
			for (const run of runs)
				await labelPrinter.print(labelOf(run), run.copies, size, target, { gapMm: stock.gap, offsetX: stock.offsetX, offsetY: stock.offsetY, marginMm: stock.marginMm });
			closeBarcode();
			ui.notice(`${total} ${stock.width} × ${stock.height} mm barcode label${total === 1 ? "" : "s"} sent to the ${host ? "label printer at " + host : "USB label printer"} using item code ${safe.code}.`);
		} catch (e) {
			if (e.usbKind === "denied") return void ((await ui.confirm("Barcode labels were not printed. " + e.message + "\n\nPrint these labels through the browser print dialog now?")) && printBrowser());
			await ui.alert("Barcode labels were not printed. " + (e.message || "Check the label printer and try again."));
		}
	};
	// the label as a print-ready PNG named after the item (an item with sizes gets one file per size chosen, "Item - M.png")
	const downloadPng = async () => {
		const list = total ? runs : [{ sizeLabel: sizes[0] || "" }];
		try {
			const names = [];
			for (const run of list) names.push(await downloadLabelPng(labelOf(run), size, {}));
			ui.notice(`Downloaded ${names.join(", ")}. It is one label at its real size; print it as many times as you need.`);
		} catch (e) {
			await ui.alert("The label picture could not be downloaded. " + (e.message || ""));
		}
	};
	const detect = async () => {
		try {
			await labelPrinter.connect();
		} catch (e) {
			if (e.usbKind === "denied") return void ((await ui.confirm("Could not connect the USB barcode printer. " + e.message + "\n\nPrint these labels through the browser print dialog now?")) && printBrowser());
			await ui.alert("Could not connect the USB barcode printer. " + (e.message || ""));
		}
	};

	return (
		<Modal
			id="barcode-modal"
			open
			title="Product Barcode Labels"
			subtitle={`${stock.width} × ${stock.height} mm labels with name, description, size, barcode and price`}
			onClose={closeBarcode}
			footer={
				<>
					{usbLabels && !host && (
						<button className="btn out" onClick={detect}>
							Detect USB Label Printer
						</button>
					)}
					<button className="btn out" onClick={closeBarcode}>
						Cancel
					</button>
					<button className="btn out" id="barcode-download-png" onClick={downloadPng}>
						Download PNG
					</button>
					<button className="btn out" onClick={printBrowser}>
						Android Print
					</button>
					{usbLabels && (
						<button className="btn" onClick={printUsb}>
							Print Labels
						</button>
					)}
				</>
			}
		>
			<ModalBody>
				<div className="barcode-preview" id="barcode-preview" dangerouslySetInnerHTML={{ __html: barcodeLabelCopy(labelOf(runs[0] || { sizeLabel: sizes[0] || "" }), size) }} />
				<div className="form-grid" style={{ marginTop: 12 }}>
					{sizes.length ? (
						sizes.map((sz) => (
							<div className="field" key={sz}>
								<label htmlFor={"barcode-copies-" + sz}>Labels · Size {sz}</label>
								<input className="input" id={"barcode-copies-" + sz} type="number" min="0" max="100" value={sizeCopies[sz] ?? ""} placeholder="0" onChange={(e) => setSizeCopies({ ...sizeCopies, [sz]: e.target.value })} />
							</div>
						))
					) : (
						<div className="field">
							<label>Label copies</label>
							<input className="input" id="barcode-copies" type="number" min="1" max="100" value={copies} onChange={(e) => setCopies(e.target.value)} />
						</div>
					)}
				</div>
				<LabelStockPicker />
				<div className={"hardware-status" + (host || status.connected ? "" : " offline")} id="barcode-printer-status">
					{host ? `Network label printer at ${host}. Labels print through the Ceylonry Print Helper.` : status.message}
				</div>
			</ModalBody>
		</Modal>
	);
}
