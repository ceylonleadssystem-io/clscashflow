/**
 * Business-account session: authentication, opening the per-account database, cloud sync, subscription
 * access checks and paywall, and sign-in, register, sign-out and password-reset actions.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_OWNER_PIN, STORAGE } from "../config/constants";
import { env } from "../config/env";
import { createDatabase, databaseNameFor } from "../db/database";
import { PosStore } from "../db/PosStore";
import { friendlyAuthError, getAuthService } from "../services/auth.service";
import { CloudSyncService } from "../services/cloud.service";
import { startDiagnostics } from "../services/diagnostics.service";
import { accessAllowed, billingOverdue, billingWarning, posAccessProfile } from "../services/billing";
import {
	loadCatalogueImages,
	loadPlatformScript,
	patchReceiptSubmission,
	renderPaywall,
	sendOnboardingEmails,
	setPlatformProfile,
} from "../services/platform.service";
import { payloadToSnapshot } from "../services/sync/payload";
import { freshAccountDb, normalizeAccountDb } from "../services/sync/account";
import { T } from "../db/tables";
import { assistActive, assistInfo, assistStore, prepareAssist } from "../services/assist";
import { adminApi } from "../admin-app/adminApi";
import { posRedirect } from "../domain/posRoute";
import { handOff } from "../services/handoff";
import { createLogger } from "../utils/logger";

const log = createLogger("session");

/**
 * Business-account session: authentication, workspace (per-account
 * WatermelonDB), cloud sync, subscription gate.
 *
 *  phase: booting -> signed-out -> activating -> ready   (or "error")
 */
const SessionContext = createContext(null);

const readJson = (key) => {
	try {
		return JSON.parse(localStorage.getItem(key) || "null");
	} catch {
		return null;
	}
};

export function SessionProvider({ children }) {
	const auth = useMemo(() => getAuthService(), []);
	const [phase, setPhase] = useState("booting");
	const [authError, setAuthError] = useState("");
	const [workspace, setWorkspace] = useState(null);
	const [cloudStatus, setCloudStatus] = useState({ message: "Connecting to cloud…", state: "syncing" });
	const [billing, setBilling] = useState({ profile: null, allowed: true, warning: "" });
	const [restoredNotice, setRestoredNotice] = useState(false);
	const activating = useRef("");
	const cloudRef = useRef(null);
	// Assist mode: the admin portal opened this tab on a copy of a client's configuration (see services/assist.js). No business sign-in, no cloud.
	const assist = useMemo(() => assistActive(), []);

	// Live access from the admin portal: `#cls-access=<userId>.<secret>` signs this tab in as the client (token made by the admin function).
	const access = useRef(null);
	if (access.current === null) {
		const m = /^#cls-access=([^.&]+)\.([^.&]+)$/.exec(location.hash);
		access.current = m && auth.kind === "appwrite" ? { userId: decodeURIComponent(m[1]), secret: decodeURIComponent(m[2]) } : false;
		if (m) history.replaceState(null, "", location.pathname + location.search);
		if (access.current) sessionStorage.setItem(STORAGE.loginUid, access.current.userId);
	}
	useEffect(() => {
		const a = access.current;
		if (!a) return;
		access.current = false;
		auth.clsBackend().auth().signInWithToken(a.userId, a.secret).then(
			() => setAuthError(""),
			(e) => {
				sessionStorage.removeItem(STORAGE.loginUid);
				log.warn("live access sign-in failed", e);
				setAuthError("The link to open this POS has expired. Open it again from the admin portal.");
			},
		);
	}, [auth]);

	const reset = useCallback((message = "") => {
		cloudRef.current?.stop();
		cloudRef.current = null;
		activating.current = "";
		setWorkspace(null);
		setBilling({ profile: null, allowed: true, warning: "" }); // the next account starts unblocked until its own check runs
		setPhase("signed-out");
		setAuthError(message);
		localStorage.removeItem(STORAGE.businessAuth);
		localStorage.removeItem(STORAGE.userSession);
		log.info("session reset", { phase: "signed-out" });
	}, []);

	const activate = useCallback(
		async (user) => {
			if (!user || activating.current === user.uid) return;
			// The ref (not state) guards against duplicate activations from overlapping onChange/signIn calls.
			activating.current = user.uid;
			const startedAt = performance.now();
			log.info("activating workspace", { provider: auth.kind });
			setPhase("activating");
			try {
				if (auth.kind === "appwrite") {
					const fb = auth.clsBackend();
					const cloud = new CloudSyncService({ clsBackend: fb, onStatus: setCloudStatus });
					cloudRef.current = cloud;
					const ctx = await cloud.resolveWorkspace(user);
					const profileMs = Math.round(performance.now() - startedAt);
					const dbName = databaseNameFor(ctx.workspaceUid);
					const store = new PosStore(createDatabase(dbName));
					const previousUid = localStorage.getItem(STORAGE.businessUid) || "";
					if (previousUid !== ctx.workspaceUid) localStorage.removeItem(STORAGE.userSession);
					localStorage.setItem(STORAGE.businessUid, ctx.workspaceUid);
					const profile = posAccessProfile(ctx.profile, user);
					setPlatformProfile(profile);
					const { restoredCatalogue } = await cloud.attach(store, ctx, {
						dbName,
						legacyPayloads: [readJson(STORAGE.KEY + "-" + ctx.workspaceUid), readJson(STORAGE.KEY)],
					});
					log.info("boot timing", { profileMs, attachMs: Math.round(performance.now() - startedAt) - profileMs });
					if (restoredCatalogue) setRestoredNotice(true);
					// the business type decides which POS address the business belongs on: move there now, before the POS opens (no second sign-in)
					const snapshot = await store.readSnapshot();
					const elsewhere = posRedirect(snapshot.settings || {}, location);
					if (elsewhere) {
						await handOff(user, elsewhere);
						return;
					}
					localStorage.setItem(STORAGE.businessAuth, "1");
					const allowed = accessAllowed(profile);
					setBilling({ profile, allowed, warning: billingWarning(profile), overdue: billingOverdue(profile) });
					cloud.start();
					if (navigator.onLine) loadPlatformScript().then(() => patchReceiptSubmission(fb)); // billing widgets and receipt e-mail need the connection; offline they are skipped
					sendOnboardingEmails(user, ctx.profile);
					if (!allowed) {
						try {
							if (!navigator.onLine) throw new Error("offline");
							await ctx.userRef.set(
								{
									posSubscriptionStatus: "payment-required",
									posAccountPaused: true,
									posPaymentReminderStatus: "due",
									posPaymentReminderAt: new Date().toISOString(),
								},
								{ merge: true },
							);
						} catch (e) {
							log.warn("could not flag account as payment-required", e);
							/* non-fatal */
						}
						renderPaywall(profile);
					}
					setWorkspace({ store, dbName, ctx, cloud, workspaceUid: ctx.workspaceUid, user, profile });
				} else {
					// local provider: one database on this device, no cloud
					const dbName = databaseNameFor("");
					const store = new PosStore(createDatabase(dbName));
					await seedLocalWorkspace(store, user);
					localStorage.setItem(STORAGE.businessAuth, "1");
					setBilling({ profile: null, allowed: true, warning: "" });
					setWorkspace({ store, dbName, ctx: { workspaceUid: "local", workspaceUser: user }, cloud: null, workspaceUid: "local", user, profile: {} });
				}
				loadCatalogueImages();
				setPhase("ready");
				setAuthError("");
				log.info("workspace ready", { provider: auth.kind, totalMs: Math.round(performance.now() - startedAt) });
			} catch (e) {
				log.error("POS account could not be activated", e);
				activating.current = "";
				setAuthError(e?.message || "Could not load the POS account.");
				setPhase("signed-out");
			}
		},
		[auth],
	);

	useEffect(() => {
		if (!assist) return;
		setPhase("activating");
		(async () => {
			try {
				const info = await prepareAssist(assistInfo(), async () => (await adminApi({ action: "get", userId: assistInfo().accountId })).workspace);
				const user = { uid: "assist-" + info.accountId, email: "", displayName: "Ceylonry Support" };
				setWorkspace({ store: assistStore(info.dbName), dbName: info.dbName, ctx: { workspaceUid: user.uid, workspaceUser: user }, cloud: null, workspaceUid: user.uid, user, profile: {} });
				setBilling({ profile: null, allowed: true, warning: "" });
				setPhase("ready");
				log.info("assist workspace ready", { accountId: info.accountId });
			} catch (e) {
				log.error("assist copy could not be opened", e);
				setAuthError(e?.message || "Could not open the copy of this POS.");
				setPhase("error");
			}
		})();
	}, [assist]);

	useEffect(() => {
		if (assist) return undefined;
		const unsub = auth.onChange((user) => {
			const approved = sessionStorage.getItem(STORAGE.loginUid) || "";
			if (user && (auth.kind === "local" || approved === user.uid || user.offlineResume)) {
				activate(user);
				return;
			}
			cloudRef.current?.stop();
			activating.current = "";
			setWorkspace(null);
			setPhase("signed-out");
			localStorage.removeItem(STORAGE.businessAuth);
			localStorage.removeItem(STORAGE.userSession);
			if (user) setAuthError("Sign in to this POS with the business account you want to use.");
			else if (approved)
				setAuthError("Your login session expired. Sign in again to resume cloud sync. Changes on this device are preserved.");
		});
		return () => unsub?.();
	}, [auth, activate, assist]);

	// Support: send the device log straight to the administrator's browser when they request it (cloud accounts, or local dev)
	useEffect(() => {
		if (phase !== "ready" || (!workspace?.cloud && env.authProvider !== "local")) return undefined;
		return startDiagnostics(() => auth.currentUser?.getIdToken());
	}, [phase, workspace, auth]);

	// Administrators can disable/enable an account (non-payment) at any time: re-check the profile
	useEffect(() => {
		if (phase !== "ready" || !workspace?.cloud) return undefined;
		const check = async () => {
			if (!navigator.onLine) return;
			try {
				const ctx = await workspace.cloud.resolveWorkspace(workspace.user);
				const profile = posAccessProfile(ctx.profile, workspace.user);
				const allowed = accessAllowed(profile);
				setPlatformProfile(profile);
				setBilling((b) => {
					if (b.allowed === allowed && b.profile?.subscriptionStatus === profile.subscriptionStatus && b.warning === billingWarning(profile)) return b;
					return { profile, allowed, warning: billingWarning(profile), overdue: billingOverdue(profile) };
				});
				if (!allowed) renderPaywall(profile);
				else {
					document.getElementById("cls-paywall")?.remove();
					document.body.classList.remove("cls-trial-ended");
				}
			} catch (e) {
				log.warn("account access re-check failed; keeping current state", e);
				/* offline or transient: keep the current state */
			}
		};
		const id = setInterval(check, 60000);
		return () => clearInterval(id);
	}, [phase, workspace]);

	const signIn = useCallback(
		async (email, password) => {
			setAuthError("Signing in securely…");
			try {
				sessionStorage.removeItem(STORAGE.loginUid);
				const user = await auth.signIn(email, password);
				sessionStorage.setItem(STORAGE.loginUid, user.uid);
				setAuthError("");
				log.info("business login succeeded");
				await activate(user);
			} catch (e) {
				sessionStorage.removeItem(STORAGE.loginUid);
				log.warn("business login failed", e);
				setAuthError(auth.kind === "appwrite" ? friendlyAuthError(e) : e.message);
			}
		},
		[auth, activate],
	);

	const register = useCallback(
		async (email, password) => {
			try {
				const user = await auth.register(email, password);
				sessionStorage.setItem(STORAGE.loginUid, user.uid);
				await activate(user);
			} catch (e) {
				log.warn("business registration failed", e);
				setAuthError(e.message);
			}
		},
		[auth, activate],
	);

	const signOut = useCallback(async () => {
		cloudRef.current?.stop();
		sessionStorage.removeItem(STORAGE.loginUid);
		try {
			await auth.signOut();
		} catch (e) {
			log.warn("Cloud sign-out will finish when the connection returns", e);
		}
		log.info("business sign-out");
		// the payment popups from platform.js sit above the app; take them away with the session
		["cls-paywall", "cls-bank-payment-modal"].forEach((id) => document.getElementById(id)?.remove());
		document.body.classList.remove("cls-trial-ended");
		reset("");
	}, [auth, reset]);

	// The paywall and bank-transfer popups (assets/platform.js) call window.clsSignOut from their Sign out button (BUG 012).
	useEffect(() => {
		window.clsSignOut = signOut;
		return () => {
			if (window.clsSignOut === signOut) delete window.clsSignOut;
		};
	}, [signOut]);

	const resetPassword = useCallback(
		async (email) => {
			if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return setAuthError("Enter your business email first.");
			try {
				setAuthError("Sending password reset link…");
				await auth.resetPassword(email);
				setAuthError("Password reset link sent. Check your email, set a new password, then return here to sign in.");
			} catch (e) {
				log.warn("password reset request failed", e);
				setAuthError(e?.message || "Could not send the password reset link.");
			}
		},
		[auth],
	);

	const value = useMemo(
		() => ({
			phase,
			authKind: assist ? "assist" : auth.kind,
			assist,
			auth,
			authError,
			setAuthError,
			workspace,
			cloudStatus,
			billing,
			restoredNotice,
			signIn,
			register,
			signOut,
			resetPassword,
			retrySync: () => cloudRef.current?.retry(),
			syncNow: () => cloudRef.current?.syncNow?.(),
		}),
		[phase, auth, assist, authError, workspace, cloudStatus, billing, restoredNotice, signIn, register, signOut, resetPassword],
	);
	return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export const useSession = () => useContext(SessionContext);

/** Local mode bootstrap: import the legacy localStorage blob or seed the defaults. */
async function seedLocalWorkspace(store, user) {
	const snap = await store.readSnapshot();
	if (snap.users.length || snap.products.length) return;
	const legacy = readJson(STORAGE.KEY);
	if (legacy && (legacy.users?.length || legacy.products?.length)) {
		await store.replaceAll(payloadToSnapshot(normalizeAccountDb(legacy, {}, { uid: "local", email: user.email })), { preserveTimestamps: false });
		return;
	}
	const fresh = freshAccountDb({ name: "Owner", bizName: "My Business" }, { uid: "local", email: user.email });
	const now = new Date().toISOString();
	fresh.products = [
		{ id: "p1", name: "Milk Tea", type: "Product", code: "DRK-001", category: "Drinks", cost: 110, price: 250, modifierIds: [], recipe: [] },
		{ id: "p2", name: "Iced Coffee", type: "Product", code: "DRK-002", category: "Drinks", cost: 240, price: 550, modifierIds: [], recipe: [] },
		{ id: "p3", name: "Chicken Sandwich", type: "Product", code: "FOD-001", category: "Food", cost: 430, price: 850, modifierIds: [], recipe: [] },
		{ id: "p4", name: "Delivery Fee", type: "Service", code: "SRV-001", category: "Services", cost: 150, price: 350, modifierIds: [], recipe: [] },
	];
	fresh.categories = ["Drinks", "Food", "Services"];
	fresh.users[0].pin = DEFAULT_OWNER_PIN;
	fresh.users[0].createdAt = now;
	await store.replaceAll(payloadToSnapshot(fresh), { preserveTimestamps: false });
	void T;
}
