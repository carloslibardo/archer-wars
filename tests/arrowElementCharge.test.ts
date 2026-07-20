import { describe, expect, it } from "vitest";
import { ArrowElementChargeStore } from "../src/vscripts/lib/arrowElementCharge";

describe("ArrowElementChargeStore", () => {
    it("returns [] for an unknown ability", () => {
        expect(new ArrowElementChargeStore().get(42)).toEqual([]);
    });

    it("stores and reads without clearing (multi-projectile casts read repeatedly)", () => {
        const store = new ArrowElementChargeStore();
        store.set(7, ["fire", "frost", "lightning"]);
        expect(store.get(7)).toEqual(["fire", "frost", "lightning"]);
        expect(store.get(7)).toEqual(["fire", "frost", "lightning"]);
    });

    it("a new cast overwrites the prior roll for the same ability", () => {
        const store = new ArrowElementChargeStore();
        store.set(7, ["fire"]);
        store.set(7, []);
        expect(store.get(7)).toEqual([]);
    });

    it("clear removes the entry", () => {
        const store = new ArrowElementChargeStore();
        store.set(7, ["frost"]);
        store.clear(7);
        expect(store.get(7)).toEqual([]);
    });
});
