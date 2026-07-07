import { describe, expect, it } from "vitest";
import {
    ALL_ELEMENTS,
    ELEMENTAL_BOW_COMPONENTS,
    rollElementalProcs,
    shouldMergeElementalBow,
} from "../elementalBow";

describe("shouldMergeElementalBow", () => {
    it("merges only when all three component bows are owned", () => {
        expect(shouldMergeElementalBow([...ELEMENTAL_BOW_COMPONENTS])).toBe(true);
        expect(
            shouldMergeElementalBow(["item_phoenix_shortbow", "item_jotnar_warbow"]),
        ).toBe(false);
        expect(shouldMergeElementalBow([])).toBe(false);
    });

    it("ignores unrelated items mixed into the inventory", () => {
        expect(
            shouldMergeElementalBow([
                "item_elven_boots",
                ...ELEMENTAL_BOW_COMPONENTS,
                "item_lifesteal_mask",
            ]),
        ).toBe(true);
    });
});

describe("rollElementalProcs", () => {
    it("returns no elements when the proc roll misses", () => {
        expect(rollElementalProcs({ procRoll: 30, allRoll: 0, pickRoll: 0 }, 25, 20)).toEqual([]);
        // Boundary: roll exactly at chance misses (strict <).
        expect(rollElementalProcs({ procRoll: 25, allRoll: 0, pickRoll: 0 }, 25, 20)).toEqual([]);
    });

    it("returns ALL THREE elements when the all-roll hits", () => {
        expect(rollElementalProcs({ procRoll: 0, allRoll: 5, pickRoll: 0 }, 25, 20)).toEqual([
            ...ALL_ELEMENTS,
        ]);
    });

    it("returns exactly one element per pickRoll band otherwise", () => {
        expect(rollElementalProcs({ procRoll: 0, allRoll: 90, pickRoll: 0.1 }, 25, 20)).toEqual(["fire"]);
        expect(rollElementalProcs({ procRoll: 0, allRoll: 90, pickRoll: 0.5 }, 25, 20)).toEqual(["frost"]);
        expect(rollElementalProcs({ procRoll: 0, allRoll: 90, pickRoll: 0.9 }, 25, 20)).toEqual(["lightning"]);
        // pickRoll exactly 1.0 (RandomFloat can return the max) clamps to the last element.
        expect(rollElementalProcs({ procRoll: 0, allRoll: 90, pickRoll: 1.0 }, 25, 20)).toEqual(["lightning"]);
    });
});
