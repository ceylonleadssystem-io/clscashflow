/**
 * Vehicle photos in the business owner's Google Drive (Automobile). The sign-in secret and token live in the Netlify
 * function `gdrive`; the browser only sends the original file to the upload session that function opens.
 */
import { env } from "../config/env";
import { authHeaders } from "./imageStorage";

async function call(body) {
	const headers = await authHeaders();
	if (!headers) throw new Error("Sign in with your cloud business account to use Google Drive.");
	const res = await fetch(env.driveFunctionUrl, { method: "POST", headers, body: JSON.stringify(body) });
	const json = await res.json().catch(() => ({}));
	if (!res.ok || json.ok === false) throw new Error(json.error || "Google Drive request failed (" + res.status + ")");
	return json;
}

const returnAddress = () => window.location.origin + window.location.pathname;

export async function connectDrive() {
	window.location.assign((await call({ action: "url", redirect: returnAddress() })).url);
}

/** Google sends the owner back with ?code&state: finishes the sign-in and returns the account's email, or null when this is not such a visit. */
export async function finishDriveSignIn() {
	const params = new URLSearchParams(window.location.search);
	const state = params.get("state") || "";
	if (!state.startsWith("gdrive.")) return null;
	window.history.replaceState(null, "", window.location.pathname); // the one-time code does not stay in the address
	if (!params.get("code")) throw new Error("Google Drive was not connected.");
	return (await call({ action: "connect", code: params.get("code"), state, redirect: returnAddress() })).email;
}

export const disconnectDrive = () => call({ action: "disconnect" });

const justUploaded = new Map(); // drive id -> local URL, shown while Drive is still making its own preview
const loaded = new Map(); // "id:size" -> Promise<data URL>

// XMLHttpRequest because fetch cannot report how much of the file has been sent
const put = (url, file, onProgress) =>
	new Promise((resolve, reject) => {
		const fail = () => reject(new Error("Google Drive did not accept the photo."));
		const xhr = new XMLHttpRequest();
		xhr.open("PUT", url);
		xhr.setRequestHeader("Content-Type", file.type);
		xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total);
		xhr.onerror = fail;
		xhr.onload = () => {
			try {
				const { id } = JSON.parse(xhr.responseText);
				return xhr.status < 300 && id ? resolve(id) : fail();
			} catch {
				return fail();
			}
		};
		xhr.send(file);
	});

/** Uploads the file exactly as chosen (full quality) and returns its Drive id. `onProgress` gets 0 to 1. */
export async function uploadDrivePhoto(file, registration, section, onProgress) {
	const { uploadUrl } = await call({ action: "upload", fileName: file.name, mimeType: file.type, size: file.size, registration, section });
	const id = await put(uploadUrl, file, onProgress);
	if (/^image\/(jpeg|png|webp|gif)$/.test(file.type)) justUploaded.set(id, URL.createObjectURL(file));
	return id;
}

export function drivePhoto(id, size) {
	if (justUploaded.has(id)) return Promise.resolve(justUploaded.get(id));
	const key = id + ":" + size;
	if (!loaded.has(key))
		loaded.set(
			key,
			call({ action: "image", id, size }).then(
				(r) => r.data,
				(e) => {
					loaded.delete(key); // try again next time it is shown
					throw e;
				},
			),
		);
	return loaded.get(key);
}
