import { describe, expect, it } from "vitest";
import { createHarness } from "./harness";

describe("Automobile vehicle photos (#270)", () => {
	const form = { customerId: "c1", registration: "CAB-1234", make: "Toyota", model: "Aqua", year: "", colour: "", category: "Sedan", notes: "" };

	it("keeps the photos on the vehicle through an edit, a removal and a save without the field", async () => {
		const h = await createHarness();
		const v = await h.svc.detailing.saveVehicle({ ...form, images: ["https://x/1.jpg", "https://x/2.jpg"] });
		expect(h.data().vehicles[0].images).toEqual(["https://x/1.jpg", "https://x/2.jpg"]);
		await h.svc.detailing.saveVehicle({ ...form, id: v.id, colour: "Red" });
		expect(h.data().vehicles[0].images).toHaveLength(2);
		await h.svc.detailing.saveVehicle({ ...form, id: v.id, images: [] });
		expect(h.data().vehicles[0].images).toEqual([]);
	});

	it("keeps no more than twenty", async () => {
		const h = await createHarness();
		await h.svc.detailing.saveVehicle({ ...form, images: Array.from({ length: 25 }, (_, i) => "p" + i) });
		expect(h.data().vehicles[0].images).toHaveLength(20);
	});
});
