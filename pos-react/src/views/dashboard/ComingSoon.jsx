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
