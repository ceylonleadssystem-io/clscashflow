/**
 * Catalogue actions: save/delete products, categories and subcategories (with tombstones), modifier
 * groups, common modifier presets, catalogue import and applying bundled product images.
 */
import { T } from "../../db/tables";
import { nowIso } from "../../domain/format";
import { categoryKey, productCategories } from "../../domain/catalog";
import { carryCategoryRename } from "../../domain/catalogDraft";
import { defaultStationIds } from "../../domain/kitchenStations";
import { ensureProductInventory, productSizeItem } from "../../domain/inventory";
import { activeLocationIds, cleanLocationIds, newItemLocationIds } from "../../domain/menuLocation";
import { sizeSlug } from "../printing/barcode";
import { storeImage } from "../imageStorage";
import { commonModifierPresets } from "../../config/presets";
import { createLogger } from "../../utils/logger";
import { markDeleted, newId, unmarkDeletedCategory } from "./common";

const log = createLogger("catalog");

/** Products, categories, subcategories, modifier groups and catalogue import. */

/** Creates/refreshes the auto "Sellable Product" stock rows inside a transaction. */
export function syncProductInventory(tx, data, products = data.products) {
	const { inventory, changed } = ensureProductInventory(products, data.inventory, data.locations);
	if (!changed) return;
	const before = new Map(data.inventory.map((i) => [i.id, JSON.stringify(i)]));
	inventory.forEach((item) => {
		if (before.get(item.id) !== JSON.stringify(item)) tx.put(T.inventoryItems, item);
	});
}

export async function saveProduct(ctx, form) {
	const d = ctx.data();
	const name = form.name.trim();
	const chosen = form.category === "__new__" ? form.newCategory.trim() : form.category;
	const cost = Number(form.cost);
	const price = Number(form.price);
	if (!name || !chosen || !Number.isFinite(cost) || cost < 0 || !Number.isFinite(price) || price <= 0) {
		await ctx.ui.alert("Enter a valid name, main category, cost price and selling price.");
		return null;
	}
	// Stock count typed in the item form: empty = always available, a number = tracked. Items that already have a
	// stock row keep it (adjust it under Inventory & Stock); callers that send no `stock` keep the old behaviour.
	const rawStock = form.stock === undefined || form.stock === null ? undefined : String(form.stock).replace(/,/g, "").trim();
	if (rawStock && (!Number.isFinite(Number(rawStock)) || Number(rawStock) < 0)) {
		await ctx.ui.alert("Stock count must be a number of zero or more, or left empty if the item is always available.");
		return null;
	}
	// Stock counted per size (item form with a Size group): { "S": "5", "M": "" }. A number starts counting that size,
	// empty leaves it uncounted (always available). Sizes that already have a count keep it (adjust under Inventory & Stock).
	const sizeEntries = form.sizeStock && typeof form.sizeStock === "object" ? Object.entries(form.sizeStock).map(([k, v]) => [k, String(v ?? "").replace(/,/g, "").trim()]) : null;
	if (sizeEntries && sizeEntries.some(([, v]) => v && (!Number.isFinite(Number(v)) || Number(v) < 0))) {
		await ctx.ui.alert("Stock counts must be numbers of zero or more, or left empty for sizes that are always available.");
		return null;
	}
	const existingCategory = productCategories(d.categories, d.products).find((c) => c.toLowerCase() === chosen.toLowerCase());
	const category = existingCategory || chosen;
	const existing = d.products.find((p) => p.id === form.id);
	const product = {
		...(existing || { id: newId("p"), createdAt: nowIso() }),
		name,
		category,
		subcategory: form.subcategory || "",
		description: form.description === undefined ? (existing || {}).description || "" : String(form.description).trim().slice(0, 200),
		cost,
		price,
		type: form.type,
		code: form.code.trim() || "POS-" + String(Date.now()).slice(-5),
		image: await storeImage(form.image || "", "product"), // a new photo goes to cloud storage; a link or an offline failure is kept as is
		imageFit: form.imageFit || "cover",
		imagePositionX: Number.isFinite(form.imagePositionX) ? form.imagePositionX : 50,
		imagePositionY: Number.isFinite(form.imagePositionY) ? form.imagePositionY : 50,
		modifierIds: form.modifierIds || [],
		modifierRules: form.modifierRules || {},
		recipe: form.recipe || [],
		stationIds: form.stationIds === undefined ? (existing || {}).stationIds || [] : form.stationIds.map(String),
	};
	// a new item without stations goes to its category's stations, else the main kitchen station
	if (!existing && !product.stationIds.length) product.stationIds = defaultStationIds(d.settings, category, ctx.features()["checkout.kds"]);
	Object.assign(product, {
		// the locations that sell it (empty = all); a new item added while signed in to one branch belongs to that branch only
		locationIds: cleanLocationIds(form.locationIds === undefined ? (existing ? existing.locationIds : newItemLocationIds(ctx.session().locationId, activeLocationIds(d.locations))) : form.locationIds, activeLocationIds(d.locations)),
	});
	const hasStockRow = d.inventory.some((i) => String(i.productId || "") === String(product.id));
	if (rawStock !== undefined && !hasStockRow) {
		product.trackStock = rawStock !== "";
		product.stock = rawStock !== "" ? Number(rawStock) : 0;
	}
	const newSizeRows = [];
	if (sizeEntries && !d.inventory.some((i) => String(i.productId || "") === String(product.id) && !i.sizeName)) {
		const activeLocs = d.locations.filter((l) => l.active !== false);
		sizeEntries.forEach(([size, raw]) => {
			if (!raw || productSizeItem(d.inventory, product.id, size)) return;
			const qty = Number(raw);
			newSizeRows.push({
				id: "inv-product-" + product.id + "-" + sizeSlug(size),
				productId: product.id,
				sizeName: size,
				name: `${name} – ${size}`,
				sku: `${product.code}-${sizeSlug(size)}`,
				type: "Sellable Product",
				unit: "each",
				qty,
				reorder: 0,
				cost,
				supplier: "",
				autoProductStock: true,
				locationQuantities: Object.fromEntries(activeLocs.map((l) => [l.id, qty])),
				createdAt: nowIso(),
			});
		});
		const counted = [...d.inventory.filter((i) => String(i.productId || "") === String(product.id) && i.sizeName).map((i) => i.sizeName), ...newSizeRows.map((r) => r.sizeName)];
		product.sizedStock = counted;
		product.trackStock = counted.length > 0;
	}
	await ctx.store.write(async (tx) => {
		if (!d.categories.some((c) => categoryKey(c) === categoryKey(category))) {
			tx.addCategory(category);
			await unmarkDeletedCategory(tx, category);
		}
		tx.put(T.products, product);
		newSizeRows.forEach((row) => tx.put(T.inventoryItems, row));
		const products = existing ? d.products.map((p) => (p.id === product.id ? product : p)) : [product, ...d.products];
		if (ctx.features()["inventory.productStock"]) syncProductInventory(tx, d, products);
	});
	log.info(existing ? "product updated" : "product created", { productId: product.id, category });
	ctx.ui.notice(`${name} saved with cost ${fmt(cost)} and selling price ${fmt(price)}.`);
	return product;
}

const fmt = (n) => "LKR " + Number(n || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** @returns the deleted product or null. */
export async function deleteProduct(ctx, id) {
	const d = ctx.data();
	const p = d.products.find((x) => x.id === id);
	if (!p) return null;
	if (!(await ctx.ui.confirm(`Delete ${p.name}? This cannot be undone.`))) return null;
	await ctx.store.write(async (tx) => {
		await markDeleted(tx, "products", id);
		tx.remove(T.products, id);
		const stock = d.inventory.find((i) => String(i.productId || "") === String(id));
		if (stock) {
			await markDeleted(tx, "inventory", stock.id);
			tx.remove(T.inventoryItems, stock.id);
		}
	});
	log.info("product deleted", { productId: id });
	ctx.ui.notice(`${p.name} was deleted.`);
	return p;
}

// ------------------------------------------------------------- categories ---
export async function addCategory(ctx, rawName) {
	const name = String(rawName || "").trim();
	const d = ctx.data();
	if (!name) return void (await ctx.ui.alert("Enter a category name."));
	if (productCategories(d.categories, d.products).some((c) => c.toLowerCase() === name.toLowerCase()))
		return void (await ctx.ui.alert("That category already exists."));
	await ctx.store.write(async (tx) => {
		tx.addCategory(name);
		await unmarkDeletedCategory(tx, name);
		// remembered so it shows even while empty when it shares a name with a hidden legacy preset category
		const mine = d.settings.userCategories || [];
		if (!mine.some((c) => categoryKey(c) === categoryKey(name))) tx.setSetting("userCategories", [...mine, name]);
	});
	ctx.ui.notice(name + " category added.");
	return true;
}

export async function renameCategory(ctx, oldName) {
	const d = ctx.data();
	const next = ((await ctx.ui.prompt("Rename category", oldName)) || "").trim();
	if (!next || next === oldName) return;
	if (
		productCategories(d.categories, d.products).some(
			(c) => c.toLowerCase() === next.toLowerCase() && c.toLowerCase() !== oldName.toLowerCase(),
		)
	)
		return void (await ctx.ui.alert("That category already exists."));
	await ctx.store.write(async (tx) => {
		d.categories.filter((c) => categoryKey(c) === categoryKey(oldName)).forEach((c) => tx.removeCategory(c));
		tx.addCategory(next);
		d.products
			.filter((p) => String(p.category || "").toLowerCase() === oldName.toLowerCase())
			.forEach((p) => tx.put(T.products, { ...p, category: next }));
		d.subcategories.filter((s) => s.parent === oldName).forEach((s) => tx.put(T.subcategories, { ...s, parent: next }));
		await markDeleted(tx, "categories", categoryKey(oldName));
		await unmarkDeletedCategory(tx, next);
		// Availability menus, tax by category and category settings (published and draft) refer to categories by name: keep them pointing at this one
		for (const [k, v] of Object.entries(carryCategoryRename(d.settings, oldName, next))) tx.setSetting(k, v);
	});
	ctx.ui.notice(oldName + " renamed to " + next + ".");
}

export async function deleteCategory(ctx, name) {
	const d = ctx.data();
	const used = d.products.filter((p) => String(p.category || "").toLowerCase() === name.toLowerCase());
	const message = used.length
		? `Delete ${name}? Its ${used.length} item(s) will be moved to Uncategorized.`
		: `Delete the ${name} category?`;
	if (!(await ctx.ui.confirm(message))) return;
	await ctx.store.write(async (tx) => {
		d.categories.filter((c) => categoryKey(c) === categoryKey(name)).forEach((c) => tx.removeCategory(c));
		for (const s of d.subcategories.filter((x) => x.parent === name)) {
			await markDeleted(tx, "subcategories", s.id);
			tx.remove(T.subcategories, s.id);
		}
		if (used.length) {
			const fallback =
				productCategories(d.categories, d.products).find((c) => c.toLowerCase() === "uncategorized") || "Uncategorized";
			tx.addCategory(fallback);
			used.forEach((p) => tx.put(T.products, { ...p, category: fallback, subcategory: "" }));
		}
		await markDeleted(tx, "categories", categoryKey(name));
		for (const [k, v] of Object.entries(carryCategoryRename(d.settings, name, null))) tx.setSetting(k, v);
	});
	log.info("category deleted", { productsMoved: used.length });
	ctx.ui.notice(name + " category deleted.");
}

// ---------------------------------------------------------- subcategories ---
export async function addSubcategory(ctx, parent) {
	const d = ctx.data();
	const name = ((await ctx.ui.prompt("Subcategory name under " + parent)) || "").trim();
	if (!name) return;
	if (d.subcategories.some((s) => s.parent === parent && s.name.toLowerCase() === name.toLowerCase()))
		return void (await ctx.ui.alert("That subcategory already exists."));
	await ctx.store.write((tx) => tx.put(T.subcategories, { id: newId("sub-"), name, parent }));
	ctx.ui.notice(`${name} was added under ${parent}.`);
}

export async function renameSubcategory(ctx, id) {
	const d = ctx.data();
	const item = d.subcategories.find((s) => s.id === id);
	if (!item) return;
	const name = ((await ctx.ui.prompt("Rename subcategory", item.name)) || "").trim();
	if (!name || name === item.name) return;
	await ctx.store.write((tx) => {
		d.products
			.filter((p) => p.category === item.parent && p.subcategory === item.name)
			.forEach((p) => tx.put(T.products, { ...p, subcategory: name }));
		tx.put(T.subcategories, { ...item, name });
	});
}

export async function deleteSubcategory(ctx, id) {
	const d = ctx.data();
	const item = d.subcategories.find((s) => s.id === id);
	if (!item) return;
	const affected = d.products.filter((p) => p.category === item.parent && p.subcategory === item.name);
	if (
		!(await ctx.ui.confirm(
			`Delete ${item.name}? ${affected.length ? affected.length + " product(s) will keep their main category." : ""}`,
		))
	)
		return;
	await ctx.store.write(async (tx) => {
		affected.forEach((p) => tx.put(T.products, { ...p, subcategory: "" }));
		await markDeleted(tx, "subcategories", id);
		tx.remove(T.subcategories, id);
	});
}

// -------------------------------------------------------------- modifiers ---
export async function saveModifier(ctx, form) {
	const name = form.name.trim();
	const options = form.options.map((o) => ({ name: o.name.trim(), price: +o.price || 0 })).filter((o) => o.name);
	if (!name || !options.length) return void (await ctx.ui.alert("Enter a group name and at least one option."));
	const existing = ctx.data().modifiers.find((m) => m.id === form.id);
	const modifier = {
		...(existing || { id: newId("m"), createdAt: nowIso() }),
		name,
		mode: form.mode,
		required: form.required,
		options,
	};
	await ctx.store.write((tx) => tx.put(T.modifierGroups, modifier));
	return modifier;
}

export async function addCommonModifiers(ctx, { silent = false } = {}) {
	const d = ctx.data();
	let added = 0;
	await ctx.store.write((tx) => {
		commonModifierPresets(d.settings.businessType || "other").forEach((preset, index) => {
			if (d.modifiers.some((m) => m.name.toLowerCase() === preset.name.toLowerCase())) return;
			tx.put(T.modifierGroups, { ...preset, id: "m" + Date.now() + index });
			added++;
		});
	});
	if (!silent)
		ctx.ui.notice(
			added
				? added + " common modifier groups added. Edit prices and assign them to products."
				: "Common modifier groups are already available.",
		);
}

/** Removes the group from every product; returns the deleted group. */
export async function deleteModifier(ctx, id) {
	const d = ctx.data();
	const modifier = d.modifiers.find((m) => m.id === id);
	if (!modifier) return null;
	const linked = d.products.filter((p) => (p.modifierIds || []).includes(id));
	let message = `Delete the “${modifier.name}” modifier group?`;
	if (linked.length) message += ` It will also be removed from ${linked.length} linked product${linked.length === 1 ? "" : "s"}.`;
	if (!(await ctx.ui.confirm(message))) return null;
	await ctx.store.write(async (tx) => {
		linked.forEach((p) => {
			const rules = { ...(p.modifierRules || {}) };
			delete rules[id];
			tx.put(T.products, { ...p, modifierIds: p.modifierIds.filter((m) => m !== id), modifierRules: rules });
		});
		await markDeleted(tx, "modifiers", id);
		tx.remove(T.modifierGroups, id);
	});
	ctx.ui.notice(modifier.name + " was deleted.");
	return modifier;
}

// ----------------------------------------------------------------- import ---
export async function importCatalogue(ctx, rows, mode) {
	const d = ctx.data();
	const selected = rows.filter((r) => r.include);
	if (!selected.length) return void (await ctx.ui.alert("Select at least one row to import."));
	const invalid = selected.find((r) => !r.name.trim() || !r.category.trim() || !(r.price > 0));
	if (invalid) return void (await ctx.ui.alert(`Row ${invalid.rowNumber} needs a name, main category and selling price.`));
	if (mode === "replace" && !(await ctx.ui.confirm(`Replace the complete product catalogue with these ${selected.length} items? This cannot be undone.`)))
		return;
	let imported = 0;
	let updated = 0;
	let skipped = 0;
	await ctx.store.write(async (tx) => {
		let products = mode === "replace" ? [] : [...d.products];
		if (mode === "replace") for (const p of d.products) tx.remove(T.products, p.id);
		const cats = new Set(d.categories);
		const subs = [...d.subcategories];
		selected.forEach((row, index) => {
			const existing = products.find((p) => row.code && String(p.code || "").toLowerCase() === row.code.toLowerCase());
			if (existing && mode === "add") {
				skipped++;
				return;
			}
			const product = {
				...(existing || {
					id: "p-import-" + Date.now() + "-" + index,
					locationIds: newItemLocationIds(ctx.session().locationId, activeLocationIds(d.locations)), // imported while signed in to one branch: that branch's items
					modifierIds: [],
					stationIds: defaultStationIds(d.settings, row.category.trim(), ctx.features()["checkout.kds"]),
					image: "",
					imageFit: "cover",
					imagePositionX: 50,
					imagePositionY: 50,
				}),
				name: row.name.trim(),
				type: row.type,
				code: row.code.trim(),
				category: row.category.trim(),
				subcategory: row.subcategory.trim(),
				description: row.description,
				cost: +row.cost || 0,
				price: +row.price,
				stock: +row.stock || 0,
				unit: row.unit,
				supplier: row.supplier,
			};
			if (existing) {
				updated++;
				products = products.map((p) => (p.id === product.id ? product : p));
			} else {
				imported++;
				products.push(product);
			}
			tx.put(T.products, product);
			if (!cats.has(product.category)) {
				cats.add(product.category);
				tx.addCategory(product.category);
			}
			if (product.subcategory && !subs.some((s) => s.parent === product.category && s.name === product.subcategory)) {
				const sub = { id: "sub-import-" + Date.now() + "-" + index, parent: product.category, name: product.subcategory };
				subs.push(sub);
				tx.put(T.subcategories, sub);
			}
		});
		if (ctx.features()["inventory.productStock"]) syncProductInventory(tx, d, products);
	});
	log.info("catalogue imported", { mode, selected: selected.length, imported, updated, skipped, rejected: rows.length - selected.length });
	ctx.ui.notice(
		`${imported} items added${updated ? " · " + updated + " updated" : ""}${skipped ? " · " + skipped + " skipped" : ""}. Use Edit to add images and adjust details.`,
	);
	return { imported, updated, skipped };
}

/** Fills empty product images from the optional bundled catalogue photos. */
export async function applyBundledCatalogueImages(ctx, images) {
	const d = ctx.data();
	if (!/azure\s*swim/i.test(String(d.settings.business || ""))) return false;
	const changes = d.products.filter((p) => !p.image && images[String(p.code || "").trim().toUpperCase()]);
	if (!changes.length) return false;
	await ctx.store.write((tx) =>
		changes.forEach((p) =>
			tx.put(T.products, { ...p, image: images[String(p.code).trim().toUpperCase()], imageSource: "azure-swim-catalogue" }),
		),
	);
	return true;
}


// ------------------------------------------------------------- catalogue drafts ---
/**
 * Applies the catalogue drafts of Menu Admin (categoryEdits, itemEdits, groupEdits) inside the publish transaction `tx`.
 * `base` is the settings as they will be once the other drafts are published; the returned object is what must change in the settings
 * because of renamed or removed categories (menus, tax by category, category settings follow the new name).
 */
export async function applyCatalogDrafts(tx, d, drafts, base, { syncStock }) {
	const products = new Map(d.products.map((p) => [p.id, { ...p }]));
	const dirty = new Set();
	const subs = new Map(d.subcategories.map((s) => [s.id, { ...s }]));
	const subDirty = new Set();
	const patch = {};
	let settings = { ...base };
	const carry = (oldName, next) => {
		const { menuDraft: _ignored, ...p } = carryCategoryRename(settings, oldName, next);
		Object.assign(patch, p);
		settings = { ...settings, ...p };
	};
	const names = new Set(d.categories.map(categoryKey));
	const edits = drafts.categoryEdits || [];
	// adds and renames first, so a removal can move its items to a category that is new or renamed in the same publish
	for (const e of edits.filter((x) => !x.removed && !x.original)) {
		tx.addCategory(e.name);
		await unmarkDeletedCategory(tx, e.name);
		names.add(categoryKey(e.name));
		const mine = settings.userCategories || [];
		if (!mine.some((c) => categoryKey(c) === categoryKey(e.name))) {
			patch.userCategories = [...mine, e.name];
			settings = { ...settings, userCategories: patch.userCategories };
		}
	}
	for (const e of edits.filter((x) => !x.removed && x.original && x.name !== x.original)) {
		d.categories.filter((c) => categoryKey(c) === categoryKey(e.original)).forEach((c) => tx.removeCategory(c));
		tx.addCategory(e.name);
		for (const p of products.values()) if (categoryKey(p.category) === categoryKey(e.original)) (p.category = e.name), dirty.add(p.id);
		for (const x of subs.values()) if (x.parent === e.original) (x.parent = e.name), subDirty.add(x.id);
		await markDeleted(tx, "categories", categoryKey(e.original));
		await unmarkDeletedCategory(tx, e.name);
		names.delete(categoryKey(e.original));
		names.add(categoryKey(e.name));
		carry(e.original, e.name);
	}
	for (const e of edits.filter((x) => x.removed)) {
		const moved = [...products.values()].filter((p) => categoryKey(p.category) === categoryKey(e.original));
		d.categories.filter((c) => categoryKey(c) === categoryKey(e.original)).forEach((c) => tx.removeCategory(c));
		for (const s of [...subs.values()].filter((x) => x.parent === e.original)) {
			await markDeleted(tx, "subcategories", s.id);
			tx.remove(T.subcategories, s.id);
			subs.delete(s.id);
		}
		if (moved.length) {
			const fallback = e.moveTo || productCategories(d.categories, d.products).find((c) => c.toLowerCase() === "uncategorized") || "Uncategorized";
			tx.addCategory(fallback);
			await unmarkDeletedCategory(tx, fallback);
			names.add(categoryKey(fallback));
			moved.forEach((p) => ((p.category = fallback), (p.subcategory = ""), dirty.add(p.id)));
		}
		await markDeleted(tx, "categories", categoryKey(e.original));
		names.delete(categoryKey(e.original));
		carry(e.original, null);
	}
	for (const e of drafts.subcategoryEdits || []) {
		const inParent = (p) => categoryKey(p.category) === categoryKey(e.parent);
		if (e.removed) {
			if (!subs.has(e.id)) continue;
			await markDeleted(tx, "subcategories", e.id);
			tx.remove(T.subcategories, e.id);
			subs.delete(e.id);
			for (const p of products.values()) if (inParent(p) && p.subcategory === e.original) (p.subcategory = ""), dirty.add(p.id);
		} else if (e.isNew) {
			subs.set(e.id, { id: e.id, name: e.name, parent: e.parent });
			subDirty.add(e.id);
		} else if (subs.has(e.id)) {
			subs.get(e.id).name = e.name;
			subDirty.add(e.id);
			for (const p of products.values()) if (inParent(p) && p.subcategory === e.original) (p.subcategory = e.name), dirty.add(p.id);
		}
	}
	for (const id of subDirty) if (subs.has(id)) tx.put(T.subcategories, { ...subs.get(id), updatedAt: nowIso() });
	for (const e of drafts.itemEdits || []) {
		if (e.isNew) {
			const c = e.changes;
			if (!names.has(categoryKey(c.category))) {
				tx.addCategory(c.category);
				names.add(categoryKey(c.category));
			}
			products.set(e.id, {
				id: e.id, createdAt: nowIso(), type: "Product", image: "", imageFit: "cover", imagePositionX: 50, imagePositionY: 50, recipe: [], modifierRules: {}, trackStock: false, stock: 0,
				subcategory: "", description: "", stationIds: [], modifierIds: [], ...c, code: c.code || "POS-" + String(Date.now()).slice(-5),
			});
			dirty.add(e.id);
			continue;
		}
		const p = products.get(e.id);
		if (!p) continue;
		Object.assign(p, e.changes);
		if (e.changes.category && !names.has(categoryKey(e.changes.category))) {
			tx.addCategory(e.changes.category);
			names.add(categoryKey(e.changes.category));
		}
		dirty.add(p.id);
	}
	for (const e of drafts.groupEdits || []) {
		if (e.removed) {
			for (const p of products.values()) {
				if (!(p.modifierIds || []).includes(e.id)) continue;
				const rules = { ...(p.modifierRules || {}) };
				delete rules[e.id];
				p.modifierIds = p.modifierIds.filter((m) => m !== e.id);
				p.modifierRules = rules;
				dirty.add(p.id);
			}
			await markDeleted(tx, "modifiers", e.id);
			tx.remove(T.modifierGroups, e.id);
		} else {
			const existing = d.modifiers.find((m) => m.id === e.id);
			tx.put(T.modifierGroups, { ...(existing || { id: e.id, createdAt: nowIso() }), name: e.name, mode: e.mode, required: e.required, options: e.options });
		}
	}
	// a category's kitchen stations, changed in this publish, replace the stations of every item in it (also one renamed just now)
	const wasIn = new Map(d.products.map((p) => [p.id, categoryKey(p.category)]));
	for (const c of drafts.categoryStations || [])
		for (const p of products.values())
			if (categoryKey(p.category) === c.id || wasIn.get(p.id) === c.id) (p.stationIds = [...c.stationIds]), dirty.add(p.id);
	for (const id of dirty) tx.put(T.products, { ...products.get(id), updatedAt: nowIso() });
	if (dirty.size && syncStock) syncProductInventory(tx, d, [...products.values()]);
	return patch;
}
