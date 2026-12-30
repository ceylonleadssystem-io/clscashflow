import { describe, expect, it } from "vitest";
import { createHarness } from "./harness";
import { T } from "../db/tables";

describe("Automobile vehicle photos (#270, #280)", () => {
	const form = { customerId: "c1", registration: "CAB-1234", make: "Toyota", model: "Aqua", year: "", colour: "", category: "Sedan", notes: "" };
	const drive = (i) => ({ section: "front", driveId: "d" + i });

	it("keeps Drive photos through an edit, a removal and a save without the field", async () => {
		const h = await createHarness();
		const v = await h.svc.detailing.saveVehicle({ ...form, images: [drive(1), drive(2)] });
		await h.svc.detailing.saveVehicle({ ...form, id: v.id, colour: "Red" });
		expect(h.data().vehicles[0].images).toEqual([drive(1), drive(2)]);
		await h.svc.detailing.saveVehicle({ ...form, id: v.id, images: [] });
		expect(h.data().vehicles[0].images).toEqual([]);
	});

	it("refuses new photos that are not in Google Drive but keeps ones saved earlier", async () => {
		const h = await createHarness();
		const v = await h.svc.detailing.saveVehicle({ ...form, images: ["data:image/jpeg;base64,AA==", { section: "left", src: "https://x/1.jpg" }] });
		expect(h.data().vehicles[0].images).toEqual([]);
		await h.store.write((tx) => tx.put(T.vehicles, { ...h.data().vehicles[0], images: ["https://x/old.jpg"] }));
		await h.svc.detailing.saveVehicle({ ...form, id: v.id, images: ["https://x/old.jpg", "https://x/new.jpg", drive(1)] });
		expect(h.data().vehicles[0].images).toEqual(["https://x/old.jpg", drive(1)]);
	});

	it("keeps no more than twenty", async () => {
		const h = await createHarness();
		await h.svc.detailing.saveVehicle({ ...form, images: Array.from({ length: 25 }, (_, i) => drive(i)) });
		expect(h.data().vehicles[0].images).toHaveLength(20);
	});
});
