import { describe, expect, it } from "vitest";
import { SHOP_ITEMS } from "../../../lib/itemCatalog";
import { ITEM_CHECKS, missingCoverage } from "../itemChecks";

describe("item check coverage", () => {
    it("covers every catalog item", () => expect(missingCoverage()).toEqual([]));
    it("elemental bows declare a proc modifier", () => {
        expect(ITEM_CHECKS["item_jotnar_warbow"].procModifier).toBe("modifier_frost_arrow");
        expect(ITEM_CHECKS["item_phoenix_shortbow"].procModifier).toBe("modifier_burning_arrow");
        expect(ITEM_CHECKS["item_raiju_longbow"].procModifier).toBe("modifier_lightning_arrow");
    });
    it("every catalog name in ITEM_CHECKS is a real catalog item (no typos)", () => {
        const names = new Set(SHOP_ITEMS.map(i => i.internalName));
        for (const k of Object.keys(ITEM_CHECKS)) expect(names.has(k), k).toBe(true);
    });
});
