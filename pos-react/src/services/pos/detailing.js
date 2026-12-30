/**
 * Detailing actions (Automobile business type): vehicles, service packages, bookings / job cards, the job workflow,
 * stock use, invoices and payments. A fully paid invoice is also recorded as a normal POS sale, so Sales History,
 * Reports and the Dashboard include it.
 */
import { T } from "../../db/tables";
import { money, nowIso, today } from "../../domain/format";
import { applyStockChange, markDeleted, movementRow, newId, stamp } from "./common";
import { FULL_SETTINGS_ROLES } from "../../config/roles";

/** Order of a job: each step moves to the next one. Cancelled can be reached from any step before In Progress. */
export const JOB_FLOW = ["Booked", "Confirmed", "Assigned", "Travelling", "Arrived", "In Progress", "Quality Check", "Completed", "Invoiced"];

const MANAGERS = FULL_SETTINGS_ROLES;
const guard = (ctx, roles = ["owner", "manager", "admin", "cashier"]) => {
	if (roles.includes(ctx.session().user?.role)) return true;
	ctx.ui.notice("You do not have access to change detailing records.");
	return false;
};
const find = (ctx, key, id) => ctx.data()[key].find((x) => x.id === id);
const put = (ctx, table, row) => ctx.store.write((tx) => tx.put(table, row));

export const jobTotal = (job) => Math.max(0, (Number(job.price) || 0) - (Number(job.discount) || 0));
/** Technicians on a job: several can work on one vehicle. `technicianIds` is kept in the row's extra column; `technicianId` stays the first one for older code. */
export const jobTechs = (job) => (Array.isArray(job.technicianIds) && job.technicianIds.length ? job.technicianIds : job.technicianId ? [job.technicianId] : []);
export const jobPaid = (job) => (job.payments || []).reduce((a, p) => a + (Number(p.amount) || 0), 0);

export const MAX_VEHICLE_PHOTOS = 20;

export async function saveVehicle(ctx, f) {
	if (!guard(ctx)) return null;
	const registration = f.registration.trim().toUpperCase();
	if (!f.customerId || !registration) return void (await ctx.ui.alert("Select the owner and enter the registration number."));
	if (ctx.data().vehicles.some((v) => v.id !== f.id && v.registration.toUpperCase() === registration)) return void (await ctx.ui.alert("That registration already exists."));
	const old = find(ctx, "vehicles", f.id);
	// new photos must be in Google Drive; ones saved in app storage before that rule stay on the vehicle
	const kept = new Set((old?.images || []).map((p) => JSON.stringify(p)));
	const images = f.images?.filter((p) => p.driveId || kept.has(JSON.stringify(p))).slice(0, MAX_VEHICLE_PHOTOS);
	const row = { ...(old || { id: newId("veh"), createdAt: nowIso() }), customerId: f.customerId, registration, make: f.make.trim(), model: f.model.trim(), year: String(f.year || "").trim(), colour: f.colour.trim(), category: f.category, notes: f.notes.trim(), ...(images ? { images } : {}) }; // photos are kept in the row's extra column
	await put(ctx, T.vehicles, row);
	return row;
}

export async function savePackage(ctx, f) {
	if (!guard(ctx, MANAGERS)) return null;
	const price = Number(f.price);
	const durationMin = Number(f.durationMin) || 60;
	if (!f.name.trim() || !Number.isFinite(price) || price < 0) return void (await ctx.ui.alert("Enter the package name and a valid price."));
	const supplies = (f.supplies || []).filter((s) => s.itemId && Number(s.qty) > 0).map((s) => ({ itemId: s.itemId, qty: Number(s.qty) }));
	const row = { ...(find(ctx, "detailPackages", f.id) || { id: newId("pkg"), createdAt: nowIso() }), name: f.name.trim(), category: f.category, price, durationMin, description: f.description.trim(), supplies, active: f.active !== false };
	await put(ctx, T.detailPackages, row);
	return row;
}

/** Create or edit a booking. Changing the technician or time re-checks that the technician is free. */
export async function saveJob(ctx, f) {
	if (!guard(ctx)) return null;
	const d = ctx.data();
	const existing = find(ctx, "detailJobs", f.id);
	const pkg = find(ctx, "detailPackages", f.packageId);
	if (!f.customerId || !f.vehicleId || !pkg || !f.scheduledAt) return void (await ctx.ui.alert("Select the customer, vehicle, package and appointment time."));
	// completed, invoiced and cancelled jobs stay editable for owners and managers (the client asked to correct past records)
	const closed = !!existing && ["Completed", "Invoiced", "Cancelled"].includes(existing.status);
	if (closed && !MANAGERS.includes(ctx.session().user?.role)) return void (await ctx.ui.alert("Only an owner or manager can edit a closed job."));
	const veh = find(ctx, "vehicles", f.vehicleId);
	if (!veh || veh.customerId !== f.customerId) return void (await ctx.ui.alert("The vehicle does not belong to the selected customer."));
	const discount = Number(f.discount) || 0;
	const price = existing && existing.packageId === pkg.id ? Number(existing.price) : pkg.price;
	if (discount < 0 || discount > price) return void (await ctx.ui.alert("The discount cannot be more than the price."));
	// once money was recorded, the package and discount stay as invoiced
	if (existing && (existing.payments || []).length && (existing.packageId !== pkg.id || discount !== (Number(existing.discount) || 0))) return void (await ctx.ui.alert("Payments are recorded for this job, so its package and discount cannot change."));
	const techs = [...new Set(f.technicianIds || (f.technicianId ? [f.technicianId] : []))].filter(Boolean);
	if (!closed) for (const t of techs) if (clash(d, { ...f, technicianId: t }, pkg)) return void (await ctx.ui.alert(`${d.users.find((u) => u.id === t)?.name || "A technician"} already has a job at this time.`));
	let status = existing?.status || "Booked";
	if (techs.length && ["Booked", "Confirmed"].includes(status)) status = "Assigned";
	const row = { ...(existing || { id: newId("job"), createdAt: nowIso(), payments: [] }), customerId: f.customerId, vehicleId: f.vehicleId, packageId: pkg.id, packageName: pkg.name, price, discount, scheduledAt: f.scheduledAt, address: f.address.trim(), technicianId: techs[0] || "", technicianIds: techs, notes: f.notes.trim(), status };
	await put(ctx, T.detailJobs, stamp(row, ctx.session()));
	return row;
}

/** Another open job of the same technician that overlaps this one. */
function clash(d, f, pkg) {
	const start = Date.parse(f.scheduledAt);
	const end = start + (pkg.durationMin || 60) * 60000;
	return d.detailJobs.some((j) => {
		if (j.id === f.id || !jobTechs(j).includes(f.technicianId) || ["Completed", "Invoiced", "Cancelled"].includes(j.status)) return false;
		const s = Date.parse(j.scheduledAt);
		const minutes = d.detailPackages.find((p) => p.id === j.packageId)?.durationMin || 60;
		return s < end && start < s + minutes * 60000;
	});
}

/** Move a job one step forward in the workflow (or to Cancelled). */
export async function advanceJob(ctx, id, to) {
	if (!guard(ctx)) return false;
	const job = find(ctx, "detailJobs", id);
	if (!job) return void (await ctx.ui.alert("Job not found."));
	if (to === "Cancelled") {
		if (["In Progress", "Quality Check", "Completed", "Invoiced", "Cancelled"].includes(job.status)) return void (await ctx.ui.alert("This job can no longer be cancelled."));
		if (!(await ctx.ui.confirm("Cancel this booking?"))) return false;
		await put(ctx, T.detailJobs, { ...job, status: "Cancelled" });
		return true;
	}
	const from = JOB_FLOW.indexOf(job.status);
	if (to !== JOB_FLOW[from + 1] || to === "Invoiced") return void (await ctx.ui.alert("Follow the job workflow in order."));
	if (job.paused) return void (await ctx.ui.alert("Resume the job first."));
	if (["Assigned", "Travelling"].includes(to) && !jobTechs(job).length) return void (await ctx.ui.alert("Assign a technician first."));
	if (to === "In Progress" && (!job.inspection || !job.signedBy)) return void (await ctx.ui.alert("Record the inspection and the customer sign-off first."));
	const next = { ...job, status: to };
	if (to === "In Progress") next.startedAt = nowIso();
	if (to === "Completed") {
		next.completedAt = nowIso();
		return finishJob(ctx, next);
	}
	await put(ctx, T.detailJobs, next);
	return true;
}

/** Completing a job takes the package supplies out of inventory (once) and records the stock movements. */
async function finishJob(ctx, job) {
	const d = ctx.data();
	const s = ctx.session();
	const pkg = find(ctx, "detailPackages", job.packageId);
	const loc = s.locationId && s.locationId !== "all" ? s.locationId : d.locations[0]?.id;
	await ctx.store.write(async (tx) => {
		if (!job.stockDeducted) {
			for (const sup of pkg?.supplies || []) {
				const item = d.inventory.find((i) => i.id === sup.itemId);
				if (!item) continue;
				const res = applyStockChange(item, -sup.qty, loc);
				tx.put(T.inventoryItems, res.item);
				tx.put(T.stockMovements, movementRow(res.item, res.balance, -sup.qty, "Detailing job", job.id, s));
			}
		}
		tx.put(T.detailJobs, { ...job, stockDeducted: true });
	});
	return true;
}

export async function togglePause(ctx, id) {
	if (!guard(ctx)) return false;
	const job = find(ctx, "detailJobs", id);
	if (!job || job.status !== "In Progress") return void (await ctx.ui.alert("Only running jobs can be paused."));
	await put(ctx, T.detailJobs, { ...job, paused: !job.paused });
	return true;
}

/** Inspection notes and the customer's sign-off name, needed before the work starts. */
export async function saveInspection(ctx, id, { inspection, signedBy, signature }) {
	if (!guard(ctx)) return false;
	const job = find(ctx, "detailJobs", id);
	if (!job) return false;
	if (["Completed", "Invoiced", "Cancelled"].includes(job.status)) return void (await ctx.ui.alert("This job is closed."));
	if (!inspection.trim() || !signedBy.trim() || !signature) return void (await ctx.ui.alert("Enter the inspection notes, the name of the customer who signs off and capture their signature."));
	await put(ctx, T.detailJobs, { ...job, inspection: inspection.trim(), signedBy: signedBy.trim(), signature }); // signature is kept in the row's extra column
	return true;
}

/** Number the invoice and close the job. Invoice numbers run INV-0001, INV-0002... */
export async function createInvoice(ctx, id) {
	if (!guard(ctx)) return false;
	const job = find(ctx, "detailJobs", id);
	if (!job || job.status !== "Completed") return void (await ctx.ui.alert("Complete the job before invoicing."));
	if (job.invoiceNumber) return void (await ctx.ui.alert("Invoice already generated."));
	const last = ctx.data().detailJobs.reduce((m, j) => Math.max(m, Number(String(j.invoiceNumber || "").replace(/\D/g, "")) || 0), 0);
	await put(ctx, T.detailJobs, { ...job, status: "Invoiced", invoiceNumber: "INV-" + String(last + 1).padStart(4, "0"), invoicedAt: nowIso() });
	return true;
}

/** Record a payment. When the invoice is fully paid it is also written as a completed POS sale. */
export async function recordPayment(ctx, id, { method, amount }) {
	if (!guard(ctx)) return false;
	const d = ctx.data();
	const s = ctx.session();
	const job = find(ctx, "detailJobs", id);
	if (!job || !job.invoiceNumber) return void (await ctx.ui.alert("Generate the invoice first."));
	const pay = Number(amount);
	const due = jobTotal(job) - jobPaid(job);
	if (!Number.isFinite(pay) || pay <= 0) return void (await ctx.ui.alert("Enter the payment amount."));
	if (pay > due + 0.005) return void (await ctx.ui.alert(`The payment is more than the balance of ${money(due)}.`));
	const payments = [...(job.payments || []), { method, amount: pay, at: nowIso() }];
	let next = { ...job, payments };
	await ctx.store.write((tx) => {
		if (jobTotal(next) - payments.reduce((a, p) => a + p.amount, 0) < 0.005) {
			const customer = find(ctx, "customers", job.customerId);
			const methods = [...new Set(payments.map((p) => p.method))];
			const sale = stamp(
				{
					id: "det" + job.id,
					receipt: job.invoiceNumber,
					orderNumber: job.invoiceNumber,
					date: today(),
					createdAt: nowIso(),
					customerId: job.customerId,
					customerName: customer?.name || "",
					customerPhone: customer?.phone || "",
					payment: methods.length > 1 ? "Split" : methods[0],
					lines: [{ productId: job.packageId, code: "DETAIL", name: job.packageName, qty: 1, price: jobTotal(job), cost: 0, type: "service" }],
					total: jobTotal(job),
					cost: 0,
					profit: jobTotal(job),
					staffId: s.userId,
					status: "completed",
					orderChannel: "Retail",
					locationId: s.locationId && s.locationId !== "all" ? s.locationId : d.locations[0]?.id,
					businessId: s.businessId,
					committedAt: nowIso(),
				},
				s,
			);
			tx.putSale(sale);
			next = { ...next, saleId: sale.id };
		}
		tx.put(T.detailJobs, next);
	});
	return true;
}

const TABLE = { vehicles: T.vehicles, detailPackages: T.detailPackages, detailJobs: T.detailJobs };
export async function removeRecord(ctx, collection, id) {
	if (!guard(ctx, MANAGERS)) return false;
	const d = ctx.data();
	if (collection === "detailPackages" && d.detailJobs.some((j) => j.packageId === id)) return void (await ctx.ui.alert("This package is used by jobs. Switch it to inactive instead of deleting it."));
	// a vehicle with past jobs is deleted together with them (the client asked to remove old records)
	const jobs = collection === "vehicles" ? d.detailJobs.filter((j) => j.vehicleId === id) : collection === "detailJobs" ? [find(ctx, "detailJobs", id)].filter(Boolean) : [];
	const paid = jobs.filter((j) => j.saleId);
	const text =
		collection === "vehicles" && jobs.length
			? `Delete this vehicle and its ${jobs.length} job(s)?`
			: "Delete this record?";
	const warn = paid.length ? ` The ${paid.length} paid invoice(s) are also removed from Sales History and Reports.` : "";
	if (!(await ctx.ui.confirm(text + warn + " This cannot be undone."))) return false;
	// every deletion is also recorded as a tombstone: without it the next sync merges the other copy of the row back in and the record "reappears"
	await ctx.store.write(async (tx) => {
		for (const j of jobs) {
			if (j.saleId) {
				tx.removeSale(j.saleId);
				await markDeleted(tx, "sales", j.saleId);
				await markDeleted(tx, "saleReceipts", j.invoiceNumber);
			}
			if (collection === "vehicles") {
				tx.remove(T.detailJobs, j.id);
				await markDeleted(tx, "detailJobs", j.id);
			}
		}
		tx.remove(TABLE[collection], id);
		await markDeleted(tx, collection, id);
	});
	return true;
}

/**
 * The Reports page (and its PDF) for jobs scheduled between `from` and `to` (YYYY-MM-DD, either may be empty), in the model
 * reportPdf.js and reportDocument.js draw. Payments are the ones recorded on those jobs.
 */
export function detailingReport(jobs, { from = "", to = "", tech, business = "" }) {
	const inRange = jobs.filter((j) => {
		const d = (j.scheduledAt || "").slice(0, 10);
		return (!from || d >= from) && (!to || d <= to);
	});
	const done = inRange.filter((j) => ["Completed", "Invoiced"].includes(j.status));
	const section = (title, keyOf) => {
		const m = new Map();
		done.forEach((j) => {
			[].concat(keyOf(j)).forEach((k) => {
				const r = m.get(k) || { jobs: 0, revenue: 0 };
				r.jobs += 1;
				r.revenue += jobPaid(j);
				m.set(k, r);
			});
		});
		const rows = [...m.entries()].sort((a, b) => b[1].revenue - a[1].revenue).map(([k, r]) => [k, String(r.jobs), money(r.revenue)]);
		return { title, head: ["Name", "Jobs", "Payments received"], rows, empty: "No completed jobs in this period." };
	};
	return {
		title: "Detailing report",
		business,
		subtitle: from || to ? from && to ? `${from} to ${to}` : from ? `From ${from}` : `Up to ${to}` : "All dates",
		kpis: [
			{ label: "Completed jobs", value: String(done.length) },
			{ label: "Payments received", value: money(done.reduce((a, j) => a + jobPaid(j), 0)) },
			{ label: "Invoiced", value: money(done.filter((j) => j.invoiceNumber).reduce((a, j) => a + jobTotal(j), 0)) },
			{ label: "Cancelled bookings", value: String(inRange.filter((j) => j.status === "Cancelled").length) },
		],
		sections: [
			section("By package", (j) => j.packageName),
			section("By technician (each technician on a job is credited with it)", (j) => (jobTechs(j).length ? jobTechs(j).map(tech) : "Unassigned")),
		],
	};
}
