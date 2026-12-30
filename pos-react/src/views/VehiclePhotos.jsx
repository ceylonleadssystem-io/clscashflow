/**
 * A vehicle's photos, grouped by the side they show. An entry is { section, driveId } (in Google Drive) or
 * { section, src } (app storage); photos saved before sections existed are plain URL strings.
 */
import { useEffect, useState } from "react";
import { drivePhoto } from "../services/googleDrive";

export const PHOTO_SECTIONS = [
	["front", "Front"],
	["left", "Left"],
	["right", "Right"],
	["tail", "Tail"],
	["other", "Other"],
];
export const photoEntry = (p) => (typeof p === "string" ? { section: "other", src: p } : p);
export const photoKey = (p) => photoEntry(p).driveId || photoEntry(p).src;
/** The photo shown in the vehicle list: a front one when there is one. */
export const coverPhoto = (images = []) => images.map(photoEntry).find((p) => p.section === "front") || (images[0] && photoEntry(images[0]));

export function PhotoImage({ photo, size, alt = "", style }) {
	const [drive, setDrive] = useState({ id: "", url: "", error: "" });
	const id = photo.driveId;
	useEffect(() => {
		if (!id) return undefined;
		let live = true;
		drivePhoto(id, size).then(
			(url) => live && setDrive({ id, url, error: "" }),
			(e) => live && setDrive({ id, url: "", error: e.message }),
		);
		return () => {
			live = false;
		};
	}, [id, size]);
	const src = photo.src || (drive.id === id ? drive.url : "");
	if (!src)
		return (
			<span className="muted" title={drive.error} style={{ ...style, display: "grid", placeItems: "center", fontSize: 11 }}>
				{drive.error ? "No preview" : "Loading…"}
			</span>
		);
	return <img src={src} alt={alt} loading="lazy" style={style} />;
}

/** `onAdd(section, event)` and `onRemove(key)` make it editable; without them only sections with photos are listed. */
export function VehiclePhotos({ images = [], name, onAdd, onRemove, disabled, progress }) {
	const [open, setOpen] = useState("");
	const photos = images.map(photoEntry);
	return PHOTO_SECTIONS.map(([section, label]) => {
		const list = photos.filter((p) => p.section === section);
		if (!list.length && !onAdd) return null;
		const shown = list.find((p) => photoKey(p) === open);
		return (
			<fieldset key={section} style={{ border: 0, padding: 0, margin: "0 0 10px", minWidth: 0 }}>
				<legend style={{ fontWeight: 600, padding: 0 }}>{label}</legend>
				{onAdd && (
					<div className="photo-actions">
						{/* capture opens the camera on phones and tablets; computers show the usual file picker */}
						{[["Take photo", "btn", { capture: "environment" }], ["Upload photos", "btn out", { multiple: true }]].map(([text, look, extra]) => (
							<label key={text} className={look + (disabled ? " disabled" : "")}>
								{text}
								<input type="file" accept="image/*" {...extra} aria-label={`${text}: ${label.toLowerCase()} side`} disabled={disabled} onChange={(e) => onAdd(section, e)} />
							</label>
						))}
					</div>
				)}
				{progress?.section === section && (
					<div role="status" style={{ marginTop: 8 }}>
						<div className="muted">
							{progress.text}: {Math.round(progress.value * 100)}%
						</div>
						<progress value={progress.value} max="1" aria-label={progress.text} style={{ width: "100%", accentColor: "var(--ui-accent)" }} />
					</div>
				)}
				<div className="tools" style={{ flexWrap: "wrap", marginTop: list.length ? 6 : 0 }}>
					{list.map((p, i) => (
						<button key={photoKey(p)} type="button" aria-label={`Show ${label.toLowerCase()} photo ${i + 1} of ${name}`} aria-expanded={open === photoKey(p)} onClick={() => setOpen(open === photoKey(p) ? "" : photoKey(p))} style={{ padding: 0, border: "1px solid var(--ui-line)", borderRadius: 6, overflow: "hidden", background: "none", cursor: "pointer" }}>
							<PhotoImage photo={p} size={200} style={{ display: "block", width: 72, height: 72, objectFit: "cover" }} />
						</button>
					))}
				</div>
				{shown && (
					<figure style={{ margin: "8px 0 0" }}>
						<PhotoImage key={photoKey(shown)} photo={shown} size={1600} alt={`${label} photo of ${name}`} style={{ display: "block", maxWidth: "100%", maxHeight: "60vh", minHeight: 80, borderRadius: 6 }} />
						<div className="tools" style={{ marginTop: 6, flexWrap: "wrap" }}>
							{shown.driveId && (
								<a className="btn out" href={`https://drive.google.com/file/d/${shown.driveId}/view`} target="_blank" rel="noopener noreferrer">
									Open full quality in Drive
								</a>
							)}
							{onRemove && (
								<button type="button" className="btn out" onClick={() => onRemove(photoKey(shown))}>
									Remove this photo
								</button>
							)}
						</div>
					</figure>
				)}
			</fieldset>
		);
	});
}
