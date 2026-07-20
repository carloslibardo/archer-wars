import { describe, expect, it } from "vitest";
import { STAR_DAMAGE_MULT, STAR_SHIELD_MULT, starAdjustedDamage } from "../starBoost";

describe("star combat edge (spec 2026-07-14 v2)", () => {
    it("boosts damage dealt by the star", () => {
        expect(starAdjustedDamage(100, true, false)).toBeCloseTo(100 * STAR_DAMAGE_MULT);
    });

    it("shields damage dealt to the star", () => {
        expect(starAdjustedDamage(100, false, true)).toBeCloseTo(100 * STAR_SHIELD_MULT);
    });

    it("is the identity for hits not involving the star", () => {
        expect(starAdjustedDamage(137.5, false, false)).toBe(137.5);
    });

    it("declares the DESIGN-FRESH multipliers verbatim", () => {
        expect(STAR_DAMAGE_MULT).toBe(1.5);
        expect(STAR_SHIELD_MULT).toBe(0.7);
    });
});
