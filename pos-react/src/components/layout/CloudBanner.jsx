/**
 * Billing reminder bar under the top bar, for overdue payments only: earlier reminders are in Ceylo (domain/ceylo.js). An account
 * without Ceylo keeps every reminder here. The cloud sync state is no longer shown here: it has its own icon next to the
 * Full Screen button (see SyncIndicator).
 */
import { useSession } from "../../store/SessionProvider";
import { useFeature } from "../../store/FeatureProvider";

/** Billing reminder (legacy `pos-cloud-banner`), shown only when there is something to say. */
export function CloudBanner() {
	const { billing, authKind } = useSession();
	const on = useFeature("settings.cloudBanner");
	const ceylo = useFeature("settings.ceylo");
	if (!on || authKind !== "appwrite" || !billing.warning || (ceylo && !billing.overdue)) return null;
	return (
		<div id="pos-cloud-banner" className="pos-cloud-banner">
			<span className="pos-billing-warning">{billing.warning}</span>
		</div>
	);
}
