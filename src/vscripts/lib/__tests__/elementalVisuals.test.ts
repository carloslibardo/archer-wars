import { describe, expect, it } from "vitest";
import { ALL_ELEMENTS, ELEMENTAL_BOW_COMPONENTS, ELEMENTAL_BOW_ITEM } from "../elementalBow";
import {
    arrowProjectileForItems,
    BOW_VISUALS,
    rollArrowVisual,
    VICTIM_FX,
    winningBowVisual,
} from "../elementalVisuals";

describe("BOW_VISUALS catalog (spec 004 US1)", () => {
    it("has exactly the 4 bow items, with catalog-exact names", () => {
        const names = BOW_VISUALS.map(v => v.itemName).sort();
        expect(names).toEqual([...ELEMENTAL_BOW_COMPONENTS, ELEMENTAL_BOW_ITEM].sort());
    });

    it("maps each bow to its element (fused for the merged bow)", () => {
        const byName = Object.fromEntries(BOW_VISUALS.map(v => [v.itemName, v.element]));
        expect(byName["item_phoenix_shortbow"]).toBe("fire");
        expect(byName["item_jotnar_warbow"]).toBe("frost");
        expect(byName["item_raiju_longbow"]).toBe("lightning");
        expect(byName[ELEMENTAL_BOW_ITEM]).toBe("fused");
    });

    it("uses 4 mutually distinct particle paths (SC-001 precondition)", () => {
        const paths = BOW_VISUALS.map(v => v.projectile);
        expect(new Set(paths).size).toBe(4);
        for (const p of paths) expect(p).toMatch(/^particles\/.+\.vpcf$/);
    });
});

describe("arrowProjectileForItems precedence (spec 004 FR-002/FR-003)", () => {
    const projectileOf = (itemName: string): string => BOW_VISUALS.find(v => v.itemName === itemName)!.projectile;

    it("returns undefined when no bow is carried (ability default applies)", () => {
        expect(arrowProjectileForItems([])).toBeUndefined();
        expect(arrowProjectileForItems(["item_reinforced_bow", "item_eagle_eye"])).toBeUndefined();
    });

    it("returns the single carried bow's projectile", () => {
        expect(arrowProjectileForItems(["item_phoenix_shortbow"])).toBe(projectileOf("item_phoenix_shortbow"));
        expect(arrowProjectileForItems(["item_jotnar_warbow"])).toBe(projectileOf("item_jotnar_warbow"));
        expect(arrowProjectileForItems(["item_raiju_longbow"])).toBe(projectileOf("item_raiju_longbow"));
    });

    it("fused beats every single bow", () => {
        for (const single of ELEMENTAL_BOW_COMPONENTS) {
            expect(arrowProjectileForItems([single, ELEMENTAL_BOW_ITEM])).toBe(projectileOf(ELEMENTAL_BOW_ITEM));
        }
    });

    it("among singles: fire > frost > lightning, every pair, order-independent", () => {
        const cases: Array<[string, string]> = [
            ["item_phoenix_shortbow", "item_jotnar_warbow"],
            ["item_phoenix_shortbow", "item_raiju_longbow"],
            ["item_jotnar_warbow", "item_raiju_longbow"],
        ];
        for (const [winner, loser] of cases) {
            expect(arrowProjectileForItems([winner, loser])).toBe(projectileOf(winner));
            expect(arrowProjectileForItems([loser, winner])).toBe(projectileOf(winner));
        }
    });

    it("ignores unknown item names mixed in", () => {
        expect(arrowProjectileForItems(["item_elven_boots", "item_raiju_longbow", "item_pull_gem"])).toBe(
            projectileOf("item_raiju_longbow"),
        );
    });
});

describe("winningBowVisual precedence (R11)", () => {
    it("undefined when no bow carried", () => {
        expect(winningBowVisual([])).toBeUndefined();
        expect(winningBowVisual(["item_eagle_eye"])).toBeUndefined();
    });

    it("fused wins over any single", () => {
        expect(winningBowVisual(["item_phoenix_shortbow", "item_elemental_bow"])!.element).toBe("fused");
    });

    it("among singles fire > frost > lightning", () => {
        expect(winningBowVisual(["item_jotnar_warbow", "item_phoenix_shortbow"])!.element).toBe("fire");
        expect(winningBowVisual(["item_raiju_longbow", "item_jotnar_warbow"])!.element).toBe("frost");
        expect(winningBowVisual(["item_raiju_longbow"])!.element).toBe("lightning");
    });
});

describe("rollArrowVisual (R11 cast-time proc)", () => {
    const fused = winningBowVisual(["item_elemental_bow"])!;
    const fire = winningBowVisual(["item_phoenix_shortbow"])!;
    const lightning = winningBowVisual(["item_raiju_longbow"])!;

    it("no bow → no skin, no elements", () => {
        expect(rollArrowVisual(undefined, 0, 30)).toEqual({ elements: [] });
    });

    it("miss (roll >= chance) → no skin, no elements (strict <)", () => {
        expect(rollArrowVisual(fire, 20, 20)).toEqual({ elements: [] });
        expect(rollArrowVisual(fire, 99, 20)).toEqual({ elements: [] });
    });

    it("single proc → that bow's skin + its one element", () => {
        expect(rollArrowVisual(fire, 0, 20)).toEqual({ skin: fire.projectile, elements: ["fire"] });
        expect(rollArrowVisual(lightning, 19.9, 20)).toEqual({
            skin: lightning.projectile,
            elements: ["lightning"],
        });
    });

    it("fused proc → fused skin + ALL THREE elements in parallel", () => {
        expect(rollArrowVisual(fused, 0, 30)).toEqual({
            skin: fused.projectile,
            elements: [...ALL_ELEMENTS],
        });
    });
});

describe("VICTIM_FX (spec 004 US2/US3)", () => {
    it("covers exactly the three real elements — no fake combined 'fused' status FX", () => {
        // US3 contract: the fused bow shows the ROLLED element's FX; a fused
        // entry here would let someone ship a fake combined status visual.
        expect(Object.keys(VICTIM_FX).sort()).toEqual(["fire", "frost", "lightning"]);
    });

    it("fire and lightning carry body-effect particles (frost's live on its modifier)", () => {
        expect(VICTIM_FX.fire.effect).toMatch(/^particles\/.+\.vpcf$/);
        expect(VICTIM_FX.lightning.effect).toMatch(/^particles\/.+\.vpcf$/);
        expect(VICTIM_FX.frost.effect).toMatch(/^particles\/.+\.vpcf$/);
    });
});
