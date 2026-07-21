import { describe, expect, it } from "vitest";

import { isInheritedAbility, STOCK_MAP_ABILITIES } from "../inheritedAbilities";

describe("isInheritedAbility", () => {
    it("strips the innates the VM dump caught at level 1", () => {
        // Both were live, castable stock powers on skillshot-only archers.
        expect(isInheritedAbility("windrunner_tailwind")).toBe(true);
        expect(isInheritedAbility("clinkz_infernal_shred")).toBe(true);
    });

    it("strips an unobserved innate too", () => {
        // Three classes are tier-locked and never spawned in the smoke that
        // produced the dump, so their innates were never seen. A denylist of
        // the two known names would miss these; the predicate must not.
        expect(isInheritedAbility("hoodwink_acorn_shot")).toBe(true);
        expect(isInheritedAbility("medusa_split_shot")).toBe(true);
        expect(isInheritedAbility("sniper_take_aim")).toBe(true);
    });

    it("keeps every archer ability", () => {
        for (const name of [
            "archer_arrow",
            "archer_locate",
            "archer_fade",
            "archer_holy_arrow",
            "archer_grapple_volley",
        ]) {
            expect(isInheritedAbility(name), name).toBe(false);
        }
    });

    it("keeps talents — present but level 0, so inert", () => {
        for (const name of [
            "special_bonus_attributes",
            "special_bonus_unique_windranger_3",
            "special_bonus_attack_range_50",
        ]) {
            expect(isInheritedAbility(name), name).toBe(false);
        }
    });

    it("keeps the stock map abilities the engine grants everyone", () => {
        for (const name of STOCK_MAP_ABILITIES) {
            expect(isInheritedAbility(name), name).toBe(false);
        }
    });

    it("treats an empty slot name as nothing to strip", () => {
        expect(isInheritedAbility("")).toBe(false);
    });
});
