/**
 * Authentication abstraction with two providers behind one interface: Appwrite (production business account)
 * and a local provider (offline/dev owner login with a SHA-256 password hash). Also password hashing and friendly error messages.
 */
import { env } from "../config/env";
import { STORAGE } from "../config/constants";
import { createLogger } from "../utils/logger";
import { getAppwriteCompat, installGlobalClsBackend } from "./appwrite/appwriteCompat";

/**
 * Authentication abstraction. Components never import Appwrite - they use one
 * of two providers behind the same interface:
 *
 *   AppwriteAuthProvider  production; business account in Appwrite
 *   LocalAuthProvider     offline / development; owner e-mail + SHA-256 password
 *                         hash stored on this device (the legacy local gate)
 *
 * Interface:
 *   kind                 "appwrite" | "local"
 *   onChange(cb)         subscribe to auth-state changes -> unsubscribe fn
 *   signIn(email, pw)    -> user { uid, email, displayName, getIdToken }
 *   signOut()
 *   resetPassword(email)
 *   hasAccount()         (local provider) whether an owner login exists
 *   register(email, pw)  (local provider) create the owner login
 */
const log = createLogger("auth");
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function passwordHash(value) {
	const bytes = new TextEncoder().encode(value);
	const hash = await crypto.subtle.digest("SHA-256", bytes);
	return Array.from(new Uint8Array(hash))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

export function friendlyAuthError(error) {
	const message = String(error?.message || error || "").toLowerCase();
	if (message.includes("rate limit") || message.includes("too many") || message.includes("429"))
		return "Appwrite is temporarily rate limiting sign-ins because there were too many attempts. Wait a minute, then try once with the correct password.";
	if (message.includes("invalid") || message.includes("credential") || message.includes("password"))
		return "Incorrect POS email or password.";
	return error?.message || "Could not sign in. Check the connection and try again.";
}

class AppwriteAuthProvider {
	kind = "appwrite";
	constructor() {
		installGlobalClsBackend();
		this.fb = getAppwriteCompat();
	}
	get currentUser() {
		return this.fb.auth().currentUser;
	}
	onChange(cb) {
		return this.fb.auth().onAuthStateChanged(cb);
	}
	async signIn(email, password) {
		// Appwrite allows one active session per client; a stale one makes sign-in fail, so clear it first.
		if (this.fb.auth().currentUser) await this.fb.auth().signOut();
		try {
			const cred = await this.fb.auth().signInWithEmailAndPassword(email, password);
			log.info("sign-in succeeded", { provider: "appwrite" });
			return cred.user;
		} catch (e) {
			log.warn("sign-in failed", e, { provider: "appwrite" });
			throw e;
		}
	}
	signOut() {
		log.info("sign-out", { provider: "appwrite" });
		return this.fb.auth().signOut();
	}
	resetPassword(email) {
		return this.fb.auth().sendPasswordResetEmail(email);
	}
	hasAccount() {
		return true;
	}
	clsBackend() {
		return this.fb;
	}
}

const LOCAL_KEY = "ceylonry-pos-local-owner";

class LocalAuthProvider {
	kind = "local";
	constructor() {
		this.user = null;
		this.listeners = new Set();
	}
	_account() {
		try {
			return JSON.parse(localStorage.getItem(LOCAL_KEY) || "null");
		} catch {
			return null;
		}
	}
	get currentUser() {
		return this.user;
	}
	hasAccount() {
		return !!this._account();
	}
	accountEmail() {
		return this._account()?.email || "";
	}
	onChange(cb) {
		if (!this.listeners.size) window.addEventListener("storage", this._follow);
		this.listeners.add(cb);
		// restore the browser session (business sign-in is shared by the tabs of this browser)
		if (localStorage.getItem(STORAGE.businessAuth) === "1" && this._account()) {
			this.user = this._mkUser(this._account().email);
		}
		Promise.resolve().then(() => cb(this.user));
		return () => {
			this.listeners.delete(cb);
			if (!this.listeners.size) window.removeEventListener("storage", this._follow);
		};
	}
	/** Another tab of this browser signed in or out: follow it. */
	_follow = (e) => {
		if (e.key !== STORAGE.businessAuth) return;
		this.user = e.newValue === "1" && this._account() ? this._mkUser(this._account().email) : null;
		this._emit();
	};
	_mkUser(email) {
		return { uid: "local-" + email, email, displayName: "", getIdToken: async () => "" };
	}
	_emit() {
		this.listeners.forEach((fn) => fn(this.user));
	}
	async register(email, password) {
		if (!EMAIL.test(email)) throw new Error("Enter a valid business email.");
		if (password.length < 8) throw new Error("Password must contain at least 8 characters.");
		localStorage.setItem(
			LOCAL_KEY,
			JSON.stringify({ email, passwordHash: await passwordHash(password), createdAt: new Date().toISOString() }),
		);
		return this.signIn(email, password);
	}
	async signIn(email, password) {
		const account = this._account();
		if (!account) throw new Error("Create the business login first.");
		if (account.email !== email || account.passwordHash !== (await passwordHash(password))) {
			log.warn("local sign-in rejected");
			throw new Error("Incorrect business email or password.");
		}
		this.user = this._mkUser(email);
		localStorage.setItem(STORAGE.businessAuth, "1");
		log.info("sign-in succeeded", { provider: "local" });
		this._emit();
		return this.user;
	}
	async signOut() {
		log.info("sign-out", { provider: "local" });
		this.user = null;
		localStorage.removeItem(STORAGE.businessAuth);
		this._emit();
	}
	async resetPassword() {
		throw new Error("Password reset is only available with the Appwrite provider. Clear this device's POS login to start again.");
	}
	forget() {
		log.warn("local owner login cleared from this device");
		localStorage.removeItem(LOCAL_KEY);
	}
}

let instance = null;
export function getAuthService() {
	if (!instance) instance = env.authProvider === "local" ? new LocalAuthProvider() : new AppwriteAuthProvider();
	return instance;
}
