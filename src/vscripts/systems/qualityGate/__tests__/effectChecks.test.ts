import { describe, expect, it } from "vitest";
import { attemptCapForProcChance, displacementTowardPasses } from "../effectChecks";

describe("attemptCapForProcChance", () => {
    it("needs 1 attempt at 100%", () => expect(attemptCapForProcChance(100)).toBe(1));
    // (1-0.25)^24 ≈ 0.0010034 (NOT < 0.001); (1-0.25)^25 ≈ 0.00075263 is. 25 is
    // the correct minimal n per the doc-commented invariant, not 24 (plan typo).
    it("caps 25% at <0.1% false-fail (25 attempts)", () => expect(attemptCapForProcChance(25)).toBe(25));
    it("caps 15% within [30, 60]", () => {
        const cap = attemptCapForProcChance(15);
        expect(cap).toBeGreaterThanOrEqual(30);
        expect(cap).toBeLessThanOrEqual(60);
    });
    it("guards degenerate 0% with hard cap 60", () => expect(attemptCapForProcChance(0)).toBe(60));
});

describe("displacementTowardPasses", () => {
    it("passes when victim moved >=250u toward caster", () => {
        expect(displacementTowardPasses({ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 600, y: 0 }, 250)).toBe(true);
    });
    it("fails when victim barely moved", () => {
        expect(displacementTowardPasses({ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 950, y: 0 }, 250)).toBe(false);
    });
});
