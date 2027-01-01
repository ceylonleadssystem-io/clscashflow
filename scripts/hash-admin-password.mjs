// Creates (or updates) a POS administrator in the `admins` collection of the `pos_admin` database.
//
//   node scripts/hash-admin-password.mjs
//
// It asks for what it needs, shows a summary, and only writes after you confirm:
//   - administrator email (must be @ceylonrylabs.io), name, and the account type: "admin" (everything in the portal) or "support" (live support only)
//   - password (leave empty to generate a strong one, shown once) and the Appwrite API key (databases scope), both typed hidden
// If the email already exists you are asked whether to set a new password and re-activate the account.
// Nothing is written until you confirm. The API key and password are never printed or stored.
//
// Settings with defaults (override with environment variables): APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, APPWRITE_ADMIN_DATABASE_ID.
// On our own server it saves to PostgreSQL and asks for no key (docs/setup/pos-admin-portal.md): DATABASE_URL is set there.
// For scripts: ADMIN_EMAIL, ADMIN_NAME, ADMIN_ROLE (admin or support), ADMIN_PASSWORD and APPWRITE_API_KEY answer the matching questions;
// add ADMIN_YES=1 to skip the final confirmation. Run scripts/setup-admin-db.mjs first if the database does not exist yet
// (run it again on an existing database to add the account type field).

import { randomBytes } from "node:crypto";
import { createRequire } from "node:module";
import { createInterface } from "node:readline/promises";
import { Client, Databases, ID, Query } from "node-appwrite";

const require = createRequire(import.meta.url);
const { hashPassword, verifyPassword } = require("../netlify/lib/admin-auth.js");

const endpoint = process.env.APPWRITE_ENDPOINT || "https://sgp.cloud.appwrite.io/v1";
const project = process.env.APPWRITE_PROJECT_ID || "6a947d6e0012c551dfde";
const DB = process.env.APPWRITE_ADMIN_DATABASE_ID || "pos_admin";
const DOMAIN = "@ceylonrylabs.io";

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });
let hidden = false;
const write = rl._writeToOutput?.bind(rl);
if (write) rl._writeToOutput = (text) => (hidden ? undefined : write(text)); // typed characters stay invisible while `hidden`

// Lines are read from one iterator so typed and piped input behave the same (a question never loses a line already received).
const lines = rl[Symbol.asyncIterator]();
const readLine = async () => {
	const { value, done } = await lines.next();
	if (done) fail("Input ended before all answers were given. Nothing was written.");
	return String(value).trim();
};
const ask = async (question) => (process.stdout.write(question), readLine());
const askHidden = async (question) => {
	process.stdout.write(question);
	hidden = true;
	try {
		return await readLine();
	} finally {
		hidden = false;
		process.stdout.write("\n");
	}
};
const fail = (message) => {
	console.error("\n" + message);
	rl.close();
	process.exit(1);
};

console.log("\nAdd or update a POS administrator\n");

// 1. who
let email = (process.env.ADMIN_EMAIL || "").trim().toLowerCase();
while (!email) {
	const typed = (await ask(`Administrator email (must end with ${DOMAIN}): `)).toLowerCase();
	if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typed) || !typed.endsWith(DOMAIN)) console.log(`  Enter a valid email ending with ${DOMAIN}.`);
	else email = typed;
}
if (!email.endsWith(DOMAIN)) fail(`The email must end with ${DOMAIN}.`);
const name = (process.env.ADMIN_NAME || (await ask("Full name: "))).trim().slice(0, 120);

// the account type: a support account can only join live support sessions; it cannot open client accounts, billing or settings.
// Leaving it empty keeps the type of an existing account (a new account is a full administrator).
let roleAnswer = (process.env.ADMIN_ROLE || "").trim().toLowerCase();
while (!["admin", "support"].includes(roleAnswer)) {
	roleAnswer = (await ask("Account type: admin (everything) or support (live support only); empty keeps the current type, a new account is admin: ")).toLowerCase();
	if (!roleAnswer) break;
	if (!["admin", "support"].includes(roleAnswer)) console.log("  Type admin or support.");
}

// 2. password: your own (12+ characters, typed twice) or a generated one
let password = process.env.ADMIN_PASSWORD || "";
let generated = false;
if (!password) {
	while (!password) {
		const first = await askHidden("Password (12+ characters, leave empty to generate a strong one): ");
		if (!first) {
			password = randomBytes(15).toString("base64url"); // 20 characters, A-Z a-z 0-9 - _
			generated = true;
		} else if (first.length < 12) console.log("  Use at least 12 characters.");
		else if (first !== (await askHidden("Type the password again: "))) console.log("  The two entries do not match.");
		else password = first;
	}
}
if (password.length < 12) fail("Use at least 12 characters.");
const hash = hashPassword(password);
if (!verifyPassword(password, hash)) fail("Internal self-check failed. Nothing was created.");

// 3. where
const own = process.env.DATABASE_URL;
const pool = own && new (require("pg").Pool)({ connectionString: own, max: 1 });
const key = own || process.env.APPWRITE_API_KEY || (await askHidden("Appwrite API key (databases scope, input hidden): "));
if (!key) fail("An Appwrite API key is needed to save the administrator.");
const db = own ? require("./server/pg-admin.cjs").createAdminDb(pool) : new Databases(new Client().setEndpoint(endpoint).setProject(project).setKey(key));

let existing;
try {
	existing = (await db.listDocuments(DB, "admins", [Query.equal("email", [email]), Query.limit(1)])).documents[0];
} catch (e) {
	fail(
		e.code === 401 || e.code === 403
			? "Appwrite did not accept the API key (it needs the databases scope)."
			: e.code === 404
				? `Database "${DB}" or its "admins" collection was not found. Run scripts/setup-admin-db.mjs first.`
				: "Could not reach the database: " + (e.message || e),
	);
}

const role = roleAnswer || existing?.role || "admin";
// the type is only written when one was chosen, so this script keeps working on a database that does not have the type field yet (run scripts/setup-admin-db.mjs once to add it)
const roleField = roleAnswer ? { role: roleAnswer } : {};

// 4. confirm, then write
console.log("\nSummary");
console.log(`  Email     ${email}`);
console.log(`  Name      ${name || "(none)"}`);
console.log(`  Type      ${role === "support" ? "support (live support only)" : "admin (everything in the portal)"}`);
console.log(`  Password  ${generated ? "generated (shown after saving)" : "the one you typed"}`);
console.log(own ? "  Database  admin.admins in PostgreSQL on this server" : `  Database  ${DB} > admins on project ${project}`);
console.log(`  Action    ${existing ? "UPDATE the existing administrator: new password, account set active, lock cleared" : "CREATE a new administrator"}\n`);
if (process.env.ADMIN_YES !== "1" && !/^y(es)?$/i.test(await ask("Save to the database? (y/N): "))) fail("Cancelled. Nothing was written.");

try {
	if (existing) {
		await db.updateDocument(DB, "admins", existing.$id, { passwordHash: hash, ...roleField, ...(name ? { name } : {}), active: true, failedAttempts: 0, lockedUntil: null });
	} else {
		await db.createDocument(DB, "admins", ID.unique(), { email, name, ...roleField, passwordHash: hash, active: true, failedAttempts: 0 });
	}
} catch (e) {
	fail("Could not save: " + (e.message || e));
}
rl.close();
if (own) await pool.end();

console.log(`\nSaved: ${existing ? "updated" : "created"} administrator ${email}.`);
console.log(generated ? `\nPassword (shown once, save it in your password manager):\n${password}\n` : "\nSign in with the password you typed.\n");
if (own) console.log("Sign in at the admin portal of this server.");
else console.log("Sign in at https://admin.ceylonrylabs.io/. The API key was not stored; you can remove it from Appwrite if it was created only for this.");
