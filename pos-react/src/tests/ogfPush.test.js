import { describe, expect, it } from "vitest";
import { blankForm, formFrom, formProblems, newRegister, registerProblem, withShare, PAYMENT_ROWS, INTERVALS } from "../domain/ogfPush";
import { settingsGroups } from "../views/settings/SettingsHome";

describe("Sales push settings (OGF only)", () => {
	it("starts switched off on the test server, every 15 minutes, with OGF's defaults", () => {
		expect(blankForm()).toMatchObject({ enabled: false, environment: "test", intervalMinutes: 15, tokenPath: "/connect/token", importPath: "/api/possale/importpossaleswithitems", salesCurrency: "LKR", itemAmountBasis: "before-tax", registers: [] });
		expect(INTERVALS).toContain(60);
		expect(PAYMENT_ROWS.map((r) => r[1])).toEqual(["CASH", "CARD", "CARD", "CARD", "CARD", "CARD"]);
		expect(PAYMENT_ROWS.map((r) => r[0])).toEqual(["Cash", "Card", "Bank Transfer", "Online Payment", "Gift Card", "3rd Party"]);
	});
	it("fills in whatever a saved setting is missing and keeps what it has", () => {
		const f = formFrom({ enabled: true, propertyCode: "OGF1", registers: [{ id: "r1", posInterfaceCode: "CCB1-PS-23-00000039" }], paymentMap: { Card: "Visa" } });
		expect(f).toMatchObject({ enabled: true, propertyCode: "OGF1", environment: "test", intervalMinutes: 15 });
		expect(f.registers[0]).toEqual({ id: "r1", name: "", locationId: "", deviceId: "", posInterfaceCode: "CCB1-PS-23-00000039", clientId: "" });
		expect(f.paymentMap).toEqual({ Card: "Visa" });
		expect(formFrom(undefined)).toEqual(blankForm());
		expect(formFrom("junk")).toEqual(blankForm());
	});
	it("says what is missing before the push can be switched on", () => {
		expect(formProblems(blankForm())).toEqual(["Enter the property code OGF gave you.", "Enter the test server address.", "Add a register with its POS interface code and login."]);
		const ready = { ...blankForm(), propertyCode: "OGF1", testBaseUrl: "https://pos-api.example.com", registers: [newRegister()] };
		expect(formProblems(ready)).toEqual([]);
		expect(formProblems({ ...ready, testBaseUrl: "http://pos-api.example.com" })[0]).toMatch(/must start with https/);
		expect(formProblems({ ...ready, environment: "live" })[0]).toMatch(/live server address/);
	});
	it("sending half of the sales needs the agreement with OGF to be named; all sales is the default", () => {
		const ok = { ...blankForm(), propertyCode: "CCB1", testBaseUrl: "https://d3dsrywsljg161.cloudfront.net", registers: [newRegister()] };
		expect(blankForm()).toMatchObject({ sendShare: 100, agreementRef: "" });
		expect(formProblems({ ...ok, sendShare: 50 })).toEqual(["Name the agreement with OGF (date and who confirmed it) before sending only half of the sales."]);
		expect(formProblems({ ...ok, sendShare: 50, agreementRef: "22 Dec 2026, confirmed by OGF" })).toEqual([]);
	});
	it("fills in the approver for BREWLABS only, and keeps a reference already typed", () => {
		const shop = (code, agreementRef = "") => ({ ...blankForm(), agreementRef, registers: [{ ...newRegister(), posInterfaceCode: code }] });
		expect(withShare(shop("CCB1-PS-26-00000033"), 50).agreementRef).toBe("Approved by Sam (OGF)");
		expect(withShare(shop("CCB1-PS-26-00000033", "typed"), 50).agreementRef).toBe("typed");
		expect(withShare(shop("OTHER"), 50).agreementRef).toBe("");
		expect(withShare(shop("CCB1-PS-26-00000033"), 100).agreementRef).toBe("");
		// already on half when the page opens, or the register added afterwards: no message either
		const half = { ...shop("CCB1-PS-26-00000033"), sendShare: 50, propertyCode: "CCB1", testBaseUrl: "https://d3dsrywsljg161.cloudfront.net" };
		expect(formFrom(half).agreementRef).toBe("Approved by Sam (OGF)");
		expect(formProblems(half).join()).not.toMatch(/agreement/);
	});
	it("refuses OGF's production address while testing, and a last day before the first day", () => {
		const ok = { ...blankForm(), propertyCode: "CCB1", testBaseUrl: "https://d3dsrywsljg161.cloudfront.net", registers: [newRegister()] };
		expect(formProblems(ok)).toEqual([]);
		expect(formProblems({ ...ok, testBaseUrl: "https://mims.imonitor.center" })).toEqual(["That is OGF's production address. Use the UAT address for testing."]);
		expect(formProblems({ ...ok, environment: "live", liveBaseUrl: "https://mims.imonitor.center" })).toEqual([]);
		expect(formProblems({ ...ok, sendFrom: "2026-08-15", sendTo: "2026-01-01" })).toEqual(["The last day to send is before the first day."]);
		expect(formProblems({ ...ok, sendFrom: "2026-08-15", sendTo: "2027-08-14" })).toEqual([]);
	});
	it("a register needs its code and client ID, and a secret the first time", () => {
		const r = { ...newRegister(), posInterfaceCode: "PS-1", clientId: "cid" };
		expect(registerProblem({ ...r, posInterfaceCode: "" }, true, "")).toMatch(/interface code/);
		expect(registerProblem({ ...r, clientId: " " }, true, "")).toMatch(/client ID/);
		expect(registerProblem(r, false, "")).toMatch(/secret/);
		expect(registerProblem(r, true, "")).toBe("");
		expect(registerProblem(r, false, "abc")).toBe("");
		expect(newRegister(1).id).not.toBe(newRegister(2).id);
	});
	it("the Sales push page is listed under System Options for a Restaurant (OGF) business only", () => {
		const tabs = [{ id: "business", label: "Business Profile" }, { id: "operations", label: "Operations" }, { id: "plan", label: "Plan & Support" }];
		const keys = (salesPush) => settingsGroups({ can: () => true, serviceChargeOn: true, kitchen: true, legacyTabs: tabs, salesPush })[0].items.map((i) => i.key);
		expect(keys(true)).toContain("ogfPush");
		expect(keys(false)).not.toContain("ogfPush");
		expect(settingsGroups({ can: () => true, serviceChargeOn: true, kitchen: true, legacyTabs: tabs })[0].items.map((i) => i.label)).not.toContain("Sales push (OGF only)");
		expect(settingsGroups({ can: () => true, serviceChargeOn: true, kitchen: true, legacyTabs: tabs, salesPush: true })[0].items.find((i) => i.key === "ogfPush").label).toBe("Sales push (OGF only)");
	});
});
