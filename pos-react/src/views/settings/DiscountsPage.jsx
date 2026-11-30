/**
 * Settings > System Options > Discounts and Comps: the reasons staff pick from on the order screen, each with an optional percentage and
 * an optional manager approval, plus whether a one-off "Custom" discount needs approval.
 */
import { useState } from "react";
import { PageHeader, SectionCard, TextRow, ToggleRow } from "../../components/settings/kit/rows";
import { DetailDrawer, EmptyState, SortableList } from "../../components/settings/kit/entities";
import { MAX_REASON, discountSetup, reasonErrors } from "../../domain/discounts";
import { reorder as reorderList } from "../../domain/thirdPartyPayments";
import { useData } from "../../store/DataProvider";
import { usePos } from "../../store/PosProvider";
import { useFeature } from "../../store/FeatureProvider";

const BLANK = { name: "", percent: "", approval: false };

export function DiscountsPage() {
	const { settings } = useData();
	const { svc } = usePos();
	const enabled = useFeature("checkout.discounts");
	const { reasons, customApproval } = discountSetup(settings);
	const [edit, setEdit] = useState(null); // { id?, name, percent, approval }
	const [touched, setTouched] = useState(false);
	const errors = edit ? reasonErrors(edit, reasons.filter((r) => r.id !== edit.id)) : {};
	const close = () => (setEdit(null), setTouched(false));
	const save = async () => {
		setTouched(true);
		if (Object.keys(errors).length) return;
		if (await svc.settings.saveDiscountReason(edit)) close();
	};
	const add = (
		<button type="button" className="btn gold" id="add-discount-reason" onClick={() => setEdit({ ...BLANK })}>
			Add reason
		</button>
	);
	return (
		<>
			<PageHeader title="Discounts and Comps" description="The reasons staff choose from when they discount an order." note="They appear in the Discount box on the order screen, in this order, and in reports by name. A comp is a reason set to 100%." actions={add} />
			{!enabled && <p className="muted">Order discounts are switched off for this business, so these reasons are not shown at checkout.</p>}
			<SectionCard title="Reasons">
				{reasons.length ? (
					<SortableList
						items={reasons}
						label="Discount reason"
						onReorder={(ids) => svc.settings.reorderDiscountReasons(reorderList(reasons, ids))}
						render={(r) => (
							<div className="sk-list-line" data-discount-reason={r.id}>
								<strong>{r.name}</strong>
								<span className="muted">
									{r.percent === "" ? "Staff enter the value" : r.percent + "%"}
									{r.approval ? " · manager approval" : ""}
								</span>
								<span className="sk-list-actions">
									<button type="button" className="btn out" onClick={() => setEdit({ ...BLANK, ...r })}>
										Edit
									</button>
									<button type="button" className="btn danger" onClick={() => svc.settings.deleteDiscountReason(r.id)}>
										Delete
									</button>
								</span>
							</div>
						)}
					/>
				) : (
					<EmptyState title="No discount reasons yet" action={add}>
						Add reasons such as Staff meal, Loyal customer or Complaint. Staff can always use Custom.
					</EmptyState>
				)}
			</SectionCard>
			<SectionCard title="Custom discounts" description="Custom lets staff type a reason and a value for one order.">
				<ToggleRow id="discount-custom-approval" label="Custom needs manager approval" help="A person who may approve discounts does not need a PIN." value={customApproval} onChange={(v) => svc.settings.setDiscountCustomApproval(v)} />
			</SectionCard>
			<DetailDrawer
				open={!!edit}
				title={edit?.id ? "Edit reason" : "Add reason"}
				onClose={close}
				footer={
					<>
						<button type="button" className="btn out" onClick={close}>
							Cancel
						</button>
						<button type="button" className="btn gold" id="save-discount-reason" onClick={save}>
							Save
						</button>
					</>
				}
			>
				{edit && (
					<>
						<TextRow id="dr-name" label="Reason" help="Shown to staff and on reports." value={edit.name} max={MAX_REASON} autoFocus onChange={(name) => setEdit((x) => ({ ...x, name }))} error={touched ? errors.name : ""} />
						<TextRow id="dr-percent" label="Percentage (optional)" help="Set it to apply exactly this percentage. Leave empty and staff enter a % or LKR amount." value={String(edit.percent)} max={6} onChange={(percent) => setEdit((x) => ({ ...x, percent: percent.replace(/[^\d.]/g, "") }))} error={touched ? errors.percent : ""} />
						<ToggleRow id="dr-approval" label="Needs manager approval" help="Staff without the permission need a manager's PIN to use it." value={edit.approval} onChange={(approval) => setEdit((x) => ({ ...x, approval }))} />
					</>
				)}
			</DetailDrawer>
		</>
	);
}
