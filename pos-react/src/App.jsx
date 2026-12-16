/**
 * Root of the POS app: builds the provider tree (UI, session, data, features, modals, POS, checkout) and
 * chooses what to show - loading bar, business sign-in, staff PIN gate, stock-count page or the main Shell.
 */
import { Suspense, lazy, useEffect, useState } from "react";
import { UiProvider, useUi } from "./store/UiProvider";
import { SessionProvider, useSession } from "./store/SessionProvider";
import { DataProvider, useData } from "./store/DataProvider";
import { FeatureProvider } from "./store/FeatureProvider";
import { ModalsProvider } from "./store/ModalsProvider";
import { PosProvider, usePos } from "./store/PosProvider";
import { CheckoutProvider } from "./store/CheckoutProvider";
import { BusinessGate } from "./gates/BusinessGate";
import { StaffGate } from "./gates/StaffGate";
import { CheckoutModeGate } from "./gates/CheckoutModeGate";
import { StockCount } from "./views/StockCount";
import { AssistBar, AssistMissing } from "./components/layout/AssistBar";
import { assistActive, assistRequested } from "./services/assist";
import { Shell } from "./components/layout/Shell";
import { PortalShell } from "./components/layout/PortalShell";
import { AutomobileShell } from "./components/layout/AutomobileShell";
import { isPortalPath, isAutomobilePath, isDashboardHost } from "./config/portal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { GearLoader } from "./components/ui/GearLoader";
import { usePublicMenuSync } from "./hooks/usePublicMenuSync";
import { useEodAutoPrint } from "./hooks/useEodAutoPrint";
import { useSupportBridge } from "./hooks/useSupportBridge";
import { SupportBanner } from "./components/support/SupportBanner";
import { SupportOverlay } from "./components/support/SupportOverlay";
import { useOnlineOrdersSync } from "./hooks/useOnlineOrdersSync";

/**
 * Provider tree:
 *   Ui -> Session (auth, workspace DB, cloud sync)
 *      -> Data (live WatermelonDB snapshot) -> Features (admin switches)
 *      -> Modals -> Pos (staff session, services) -> Checkout (current order)
 */
export default function App() {
	return (
		<ErrorBoundary>
			<UiProvider>
				<SessionProvider>
					<Root />
					<SupportBanner />
					<SupportOverlay />
				</SessionProvider>
			</UiProvider>
		</ErrorBoundary>
	);
}

// Gear spinner; children replace the default "Loading information......" text.
const Loading = ({ children }) => (
	<div className="app-loading">
		<GearLoader label={children} />
	</div>
);

// DataProvider is keyed by dbName so switching business accounts remounts every provider below it
// instead of leaking the previous workspace's snapshot, staff session and cart.
function Root() {
	const { phase, workspace, assist, authError } = useSession();
	if (assistRequested() && !assistActive()) return <AssistMissing />;
	if (assist && phase === "error") return <AssistMissing message={"Could not open the copy of this POS: " + authError} />;
	if (phase === "booting") return <Loading />;
	if (phase === "signed-out") return <BusinessGate />;
	if (phase === "activating" || !workspace) return <Loading />;
	return (
		<DataProvider key={workspace.dbName} store={workspace.store}>
			<Ready />
		</DataProvider>
	);
}

function Ready() {
	const data = useData();
	// platform.js (payment screens) prices the POS plan from this; the server re-derives the amount itself.
	const tier = data.settings?.plan?.tier;
	useEffect(() => {
		window._posPlanTier = tier || "starter";
	}, [tier]);
	if (!data.ready) return <Loading />;
	return (
		<FeatureProvider>
			<ModalsProvider>
				<PosProvider>
					<CheckoutProvider>
						<PublicMenuSync />
						<SupportBridge />
						<Gate />
					</CheckoutProvider>
				</PosProvider>
			</ModalsProvider>
		</FeatureProvider>
	);
}

/** Sends the QR menu to its public link when the menu changes. */
function PublicMenuSync() {
	usePublicMenuSync();
	useOnlineOrdersSync();
	return null;
}

/** Lets a live support session open POS screens (with the client's yes) and record what it did. */
function SupportBridge() {
	useSupportBridge();
	useEodAutoPrint();
	return null;
}

const BillingPage = lazy(() => import("./views/dashboard/BillingPage").then((m) => ({ default: m.BillingPage })));

/** The dashboard has no PIN: the business email and password already identify the owner, so the owner user is signed in straight away. */
function DashboardEntry() {
	const { staffLogin } = usePos();
	const data = useData();
	const owner = data.users.find((u) => u.active !== false && u.role === "owner" && u.pin);
	const [error, setError] = useState("");
	useEffect(() => {
		if (owner && data.ready) staffLogin({ userId: owner.id, pin: owner.pin, location: "" }).then(setError);
	}, [owner?.id, data.ready]); // eslint-disable-line react-hooks/exhaustive-deps
	if (!data.ready) return <Loading>Opening your dashboard...</Loading>;
	if (!owner || error) return <StaffGate />; // no owner user to sign in as: fall back to the PIN screen
	return <Loading>Opening your dashboard...</Loading>;
}

/** The dashboard of a business whose POS is deactivated for non-payment: only Billing & Payments, so the invoice can be paid. */
function BillingOnly() {
	const { signOut } = useSession();
	return (
		<main className="main" style={{ maxWidth: 960, margin: "0 auto", padding: 16 }}>
			<h1>Billing &amp; Payments</h1>
			<p className="muted">Your POS is deactivated until the invoice below is paid. It reactivates as soon as the payment is confirmed.</p>
			<Suspense fallback={<Loading>Loading…</Loading>}>
				<BillingPage />
			</Suspense>
			<button className="btn out" type="button" onClick={signOut} style={{ marginTop: 12 }}>Sign Out Business</button>
		</main>
	);
}

function Gate() {
	const { currentUser, support, chooserOpen } = usePos();
	const { billing, restoredNotice } = useSession();
	const ui = useUi();
	const [hash, setHash] = useState(window.location.hash);
	useEffect(() => {
		const on = () => setHash(window.location.hash);
		window.addEventListener("hashchange", on);
		return () => window.removeEventListener("hashchange", on);
	}, []);
	useEffect(() => {
		if (restoredNotice) ui.notice("Your saved POS items were restored and synced.");
	}, [restoredNotice, ui]);
	if (!billing.allowed && isDashboardHost()) return <BillingOnly />; // a locked business can still reach its invoices to pay
	if (!billing.allowed) return <Loading>Subscription payment required. Pay your invoice at dashboard.ceylonrylabs.io, or complete the payment dialog.</Loading>;
	if (!currentUser && !support && isDashboardHost()) return <DashboardEntry />;
	if (!currentUser && !support)
		return (
			<>
				<StaffGate />
				{chooserOpen && <CheckoutModeGate />}
			</>
		);
	if (hash === "#/count" && !support) return <StockCount />;
	if (isPortalPath() || isDashboardHost()) return <PortalShell />;
	if (isAutomobilePath()) return <AutomobileShell />;
	return (
		<>
			<Shell />
			<AssistBar />
		</>
	);
}
