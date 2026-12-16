/** A dashboard section that is not built yet (Market, Help Center). */
export function ComingSoon({ title, text }) {
	return (
		<section className="view active" id="dashboard-soon">
			<div className="empty" role="status" style={{ padding: 40 }}>
				<h2 style={{ margin: 0 }}>{title}: coming soon</h2>
				<p className="muted">{text}</p>
			</div>
		</section>
	);
}

/** Dashboard > Help Center: the articles live on their own page. */
export function HelpCenterLink() {
	return (
		<section className="view active" id="dashboard-help">
			<div className="empty" style={{ padding: 40 }}>
				<h2 style={{ margin: 0 }}>Help Center</h2>
				<p className="muted">Articles on signing in, billing, printers, the kitchen display and more.</p>
				<a className="btn gold" href="/help/" target="_blank" rel="noopener">Open the Help Center</a>
			</div>
		</section>
	);
}
