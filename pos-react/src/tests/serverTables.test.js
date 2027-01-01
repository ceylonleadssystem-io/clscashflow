/**
 * The PostgreSQL tables on our own server (scripts/server/pg-store.cjs) get their columns from the POS table definitions. After a change to
 * src/db/tables, run `npx vitest run src/tests/serverTables.test.js -u` and commit scripts/server/pos-tables.json.
 */
import { expect, it } from "vitest";
import { TABLE_LIST } from "../db/tables";
import { PAYLOAD_ARRAYS } from "../services/sync/payload";

it("the server's POS tables have the columns of the POS", async () => {
	const lists = TABLE_LIST.filter((t) => PAYLOAD_ARRAYS.includes(t.legacyKey) || t.legacyKey === "sales");
	const out = Object.fromEntries(lists.map((t) => [t.legacyKey, { table: t.name, fields: Object.fromEntries(t.columns.filter((c) => c.key !== "seq").map((c) => [c.key, c.type])) }]));
	await expect(JSON.stringify(out, null, 1) + "\n").toMatchFileSnapshot("../../../scripts/server/pos-tables.json");
});
