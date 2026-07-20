// Per-projectile keying of the cast-time elemental roll (review MINOR:
// overlapping casts). Before this, the roll was stashed by ABILITY entindex, so
// a second cast while the first arrow was still in flight overwrote the stash
// and the OLD arrow applied the NEW roll's elements.
import { describe, expect, it } from "vitest";
import { ArrowElementChargeStore } from "../arrowElementCharge";

const ABILITY = 101;

describe("ArrowElementChargeStore — ability keying (legacy fallback)", () => {
    it("stores and reads back, non-consuming", () => {
        const store = new ArrowElementChargeStore();
        store.set(ABILITY, ["fire"]);
        expect(store.get(ABILITY)).toEqual(["fire"]);
        expect(store.get(ABILITY)).toEqual(["fire"]);
    });

    it("returns [] for an unknown ability and after clear", () => {
        const store = new ArrowElementChargeStore();
        expect(store.get(ABILITY)).toEqual([]);
        store.set(ABILITY, ["frost"]);
        store.clear(ABILITY);
        expect(store.get(ABILITY)).toEqual([]);
    });
});

describe("ArrowElementChargeStore — per-projectile keying", () => {
    it("resolves the projectile's own roll, not the ability's latest", () => {
        const store = new ArrowElementChargeStore();
        store.set(ABILITY, ["fire"]);
        store.setForProjectile(1, ["fire"]);
        // Second cast lands while projectile 1 is still in flight.
        store.set(ABILITY, ["lightning"]);
        store.setForProjectile(2, ["lightning"]);

        expect(store.resolve(ABILITY, 1)).toEqual(["fire"]);
        expect(store.resolve(ABILITY, 2)).toEqual(["lightning"]);
    });

    it("a no-proc arrow stays inert when a later cast procs", () => {
        // The empty array MUST be stored per projectile: falling through to the
        // ability key here would make an unskinned arrow apply the new element.
        const store = new ArrowElementChargeStore();
        store.set(ABILITY, []);
        store.setForProjectile(1, []);
        store.set(ABILITY, ["fire", "frost", "lightning"]);
        store.setForProjectile(2, ["fire", "frost", "lightning"]);

        expect(store.resolve(ABILITY, 1)).toEqual([]);
        expect(store.resolve(ABILITY, 2)).toEqual(["fire", "frost", "lightning"]);
    });

    it("shares one roll across every projectile of a multi-arrow cast (cone)", () => {
        const store = new ArrowElementChargeStore();
        const cone = [10, 11, 12];
        for (const id of cone) store.setForProjectile(id, ["frost"]);
        for (const id of cone) expect(store.resolve(ABILITY, id)).toEqual(["frost"]);
    });

    it("clearProjectile drops only that projectile", () => {
        const store = new ArrowElementChargeStore();
        store.setForProjectile(1, ["fire"]);
        store.setForProjectile(2, ["frost"]);
        store.clearProjectile(1);
        expect(store.resolve(ABILITY, 2)).toEqual(["frost"]);
        // Cleared entry falls back to the ability keying (empty here).
        expect(store.resolve(ABILITY, 1)).toEqual([]);
    });

    it("falls back to ability keying when no projectile id is available", () => {
        // Path taken only if the engine calls the handle-less OnProjectileHit.
        const store = new ArrowElementChargeStore();
        store.set(ABILITY, ["lightning"]);
        store.setForProjectile(1, ["fire"]);
        expect(store.resolve(ABILITY)).toEqual(["lightning"]);
        expect(store.resolve(ABILITY, undefined)).toEqual(["lightning"]);
    });

    it("projectile ids are independent of the ability key", () => {
        const store = new ArrowElementChargeStore();
        store.setForProjectile(7, ["fire"]);
        expect(store.resolve(999, 7)).toEqual(["fire"]);
    });
});
