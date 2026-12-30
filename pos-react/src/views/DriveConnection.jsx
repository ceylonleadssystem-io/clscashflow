/** Automobile > Settings: connect or disconnect the Google Drive that vehicle photos are saved to. */
import { FULL_SETTINGS_ROLES } from "../config/roles";
import { connectDrive, disconnectDrive } from "../services/googleDrive";
import { useData } from "../store/DataProvider";
import { usePos } from "../store/PosProvider";
import { useUi } from "../store/UiProvider";

export default function DriveConnection() {
	const { settings } = useData();
	const { currentUser, svc } = usePos();
	const ui = useUi();
	if (!FULL_SETTINGS_ROLES.includes(currentUser?.role)) return null;
	const email = settings.gdriveEmail;
	const disconnect = async () => {
		if (!(await ui.confirm("Disconnect Google Drive? Photos already there stay in Drive but no longer show here until it is connected again."))) return;
		try {
			await disconnectDrive();
			await svc.settings.patchSettings({ gdriveEmail: "" });
		} catch (e) {
			ui.notice(e.message);
		}
	};
	return (
		<section className="view active" style={{ marginTop: 16 }}>
			<div className="panel" style={{ maxWidth: 900 }}>
				<div className="panel-head">
					<div>
						<div className="panel-title">Google Drive</div>
						<div className="muted" style={{ overflowWrap: "anywhere" }}>
							{email ? `Vehicle photos are saved to ${email}` : "Connect your Google Drive to add vehicle photos."}
						</div>
					</div>
					{email ? (
						<button type="button" className="btn out" onClick={disconnect}>Disconnect Drive</button>
					) : (
						<button type="button" className="btn out" onClick={() => connectDrive().catch((e) => ui.notice(e.message))}>Connect Google Drive</button>
					)}
				</div>
			</div>
		</section>
	);
}
