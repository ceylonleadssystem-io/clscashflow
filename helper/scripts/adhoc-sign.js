// Mac: signs the finished app with an ad-hoc signature. Without any signature macOS says the app "is damaged and can't be opened",
// because changing the Electron app's name and plist leaves its original signature broken. (An ad-hoc signature still shows the
// "unidentified developer" prompt, but the app opens.) A real Developer ID certificate replaces this for release.
const { execFileSync } = require("node:child_process");
const path = require("node:path");

exports.default = async (context) => {
	if (context.electronPlatformName !== "darwin") return;
	const app = path.join(context.appOutDir, context.packager.appInfo.productFilename + ".app");
	execFileSync("codesign", ["--force", "--deep", "--sign", "-", app], { stdio: "inherit" });
};
