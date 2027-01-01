import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const adminRoute = (req, _res, next) => {
	if (/^\/posv2\/admin\/?(\?.*)?$/.test(req.url || "")) req.url = "/admin.html";
	if (/^\/(posv2\/)?kds\/?(\?.*)?$/i.test(req.url || "")) req.url = "/kds.html";
	// the business admin portal (/admin) is the POS app itself; it shows the portal when the path is /admin
	if (/^\/admin\/?(\?.*)?$/.test(req.url || "")) req.url = "/index.html";
	// the Automobile (detailing) system is the POS app itself; it shows the detailing pages when the path is /Automobile
	if (/^\/automobile\/?(\?.*)?$/i.test(req.url || "")) req.url = "/index.html";
	next();
};

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
	const env = loadEnv(mode, process.cwd(), "");
	return {
		base: env.VITE_BASE_PATH || "/posv2/", 
		// update here once we move to correct platform for testing purposes leave it like this 
		// base: env.VITE_BASE_PATH || "/"
		plugins: [
			react(),
			{
				// Serve the admin portal at /posv2/admin in dev and preview, like the Netlify redirect does in production.
				name: "admin-route",
				configureServer(server) {
					server.middlewares.use(adminRoute);
				},
				configurePreviewServer(server) {
					server.middlewares.use(adminRoute);
				},
			},
		],
		// our own server has its own sign-in (scripts/server/deploy.sh sets this); everywhere else it is Appwrite's
		resolve: env.VITE_ACCOUNTS === "server" ? { alias: { appwrite: fileURLToPath(new URL("./src/services/appwrite/serverAccount.js", import.meta.url)) } } : {},
		server: {
			port: 5173,
			// Netlify Functions (Appwrite document API, e-mail, onboarding...) are
			// proxied so the React dev server behaves like the deployed site.
			proxy: {
				"/.netlify/functions": {
					target: env.VITE_FUNCTIONS_PROXY || "http://localhost:8888",
					changeOrigin: true,
				},
			},
		},
		build: {
			rollupOptions: { input: { main: "index.html", admin: "admin.html", kds: "kds.html" } },
			sourcemap: true,
			manifest: "asset-manifest.json", // which files each screen needs, read by src/services/offlineFiles.js
			chunkSizeWarningLimit: 1200,
		},
		test: {
			environment: "node",
			include: ["src/tests/**/*.test.js"],
			setupFiles: ["src/tests/setup.js"],
		},
	};
});
