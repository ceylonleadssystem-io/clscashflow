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
