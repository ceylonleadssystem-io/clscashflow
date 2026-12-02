/** The Ceylonry print helper: a tray icon (Windows notification area, Mac menu bar) that runs the local print service in server.js. */
const { app, Menu, Tray, nativeImage } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { PORT, createHelper } = require("./server");

if (!app.requestSingleInstanceLock()) app.quit();
else {
	app.dock?.hide(); // a menu bar app on Mac: no Dock icon
	let tray;
	let state = "Starting…";
	let last = "No receipts printed yet";

	const extra = (process.env.CEYLONRY_HELPER_ORIGINS || "").split(",").map((s) => s.trim()).filter(Boolean);
	const server = createHelper({
		port: PORT,
		origins: extra,
		version: app.getVersion(),
		onJob: (job) => {
			last = job.ok ? `Last print: ${new Date().toLocaleTimeString()} to ${job.host}` : `Last print failed: ${job.error}`;
			menu();
		},
	});

	// the first run turns "start when I sign in" on; after that it stays as the person set it in the menu
	const startAtLoginOnce = () => {
		const marker = path.join(app.getPath("userData"), "login-item-set");
		if (!app.isPackaged || fs.existsSync(marker)) return;
		app.setLoginItemSettings({ openAtLogin: true });
		fs.writeFileSync(marker, "1");
	};

	const menu = () => {
		if (!tray) return;
		tray.setToolTip("Ceylonry print helper: " + state);
		tray.setContextMenu(
			Menu.buildFromTemplate([
				{ label: "Ceylonry print helper", enabled: false },
				{ label: state, enabled: false },
				{ label: last, enabled: false },
				{ type: "separator" },
				{ label: "Start when I sign in", type: "checkbox", checked: app.getLoginItemSettings().openAtLogin, click: (item) => app.setLoginItemSettings({ openAtLogin: item.checked }) },
				{ label: "Quit", click: () => app.quit() },
			]),
		);
	};

	server.on("error", (error) => {
		state = error.code === "EADDRINUSE" ? `Port ${PORT} is already in use` : "Could not start: " + error.message;
		menu();
	});
	server.on("listening", () => {
		state = "Running: receipts print through this computer";
		menu();
	});

	app.whenReady().then(() => {
		tray = new Tray(nativeImage.createFromPath(path.join(__dirname, "assets", "tray.png")));
		menu();
		startAtLoginOnce();
		server.listen(PORT, "127.0.0.1");
	});
	app.on("window-all-closed", () => {}); // there is no window; the tray keeps the app alive
}
