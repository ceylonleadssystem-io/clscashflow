/**
 * Table definitions for purchasing: the supplier list and purchase orders (the lines and the status history are JSON on the order).
 */
import { defineTable } from "../defineTable";

export const suppliers = defineTable("suppliers", {
	name: "string",
	contact: "string",
	phone: "string",
	email: "string",
	address: "string",
	notes: "string",
	active: "boolean",
	createdAt: "string",
	updatedAt: "string",
});

export const purchaseOrders = defineTable(
	"purchase_orders",
	{
		number: "string",
		supplierId: "string",
		supplierName: "string",
		status: "string",
		orderDate: "string",
		expectedDate: "string",
		locationId: "string",
		deliveryNote: "string",
		lines: "json", // [{ itemId, description, qty, unit, price }]
		discountPct: "number",
		taxPct: "number",
		subtotal: "number",
		discount: "number",
		tax: "number",
		total: "number",
		notes: "string",
		history: "json", // [{ at, userId, status, note }]
		createdBy: "string",
		createdAt: "string",
		updatedAt: "string",
	},
	{ order: "newest", indexed: ["supplierId"], legacyKey: "purchaseOrders" },
);

/** One delivery against a purchase order; the lines hold the accepted, damaged, rejected, excess and missing quantities. */
export const goodsReceipts = defineTable(
	"goods_receipts",
	{
		number: "string",
		purchaseOrderId: "string",
		poNumber: "string",
		supplierId: "string",
		supplierName: "string",
		receivedDate: "string",
		locationId: "string",
		lines: "json", // [{ lineIndex, itemId, description, unit, ordered, accepted, damaged, rejected, excess, missing, remarks }]
		notes: "string",
		receivedBy: "string",
		createdAt: "string",
		updatedAt: "string",
	},
	{ order: "newest", indexed: ["purchaseOrderId"], legacyKey: "goodsReceipts" },
);

/** A supplier's invoice checked against an order: the lines billed, the differences found and where it stands (matched, flagged, approved, disputed). */
export const supplierInvoices = defineTable(
	"supplier_invoices",
	{
		number: "string",
		supplierInvoiceNo: "string",
		purchaseOrderId: "string",
		poNumber: "string",
		supplierId: "string",
		supplierName: "string",
		invoiceDate: "string",
		dueDate: "string",
		lines: "json", // [{ lineIndex, description, unit, qty, price, agreedPrice, billable }]
		discountPct: "number",
		taxPct: "number",
		subtotal: "number",
		discount: "number",
		tax: "number",
		total: "number",
		expectedTotal: "number",
		totalDiff: "number",
		flags: "json", // the differences found, as sentences
		status: "string",
		notes: "string",
		history: "json", // [{ at, userId, status, note }]
		createdBy: "string",
		createdAt: "string",
		updatedAt: "string",
	},
	{ order: "newest", indexed: ["purchaseOrderId"], legacyKey: "supplierInvoices" },
);

/** Money paid to a supplier against an invoice (part payments allowed). */
export const supplierPayments = defineTable(
	"supplier_payments",
	{
		number: "string",
		invoiceId: "string",
		invoiceNumber: "string",
		supplierInvoiceNo: "string",
		supplierId: "string",
		supplierName: "string",
		amount: "number",
		date: "string",
		method: "string",
		reference: "string",
		note: "string",
		paidBy: "string",
		createdAt: "string",
		updatedAt: "string",
	},
	{ order: "newest", indexed: ["invoiceId"], legacyKey: "supplierPayments" },
);
