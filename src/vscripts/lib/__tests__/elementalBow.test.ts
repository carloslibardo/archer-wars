import { describe, expect, it } from "vitest";
import { ELEMENTAL_BOW_COMPONENTS, shouldMergeElementalBow } from "../elementalBow";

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
