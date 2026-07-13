import { describe, it, expect } from "vitest";
import {
    HOTKEY_BY_SLOT,
    CLASS_DISPLAY,
    ABILITY_DISPLAY,
    labelFor,
    buildShowcasePlan,
    ITEM_SHOWCASE,
    buildItemShowcasePlan,
    itemLabelFor,
    type ShowcaseKit,
} from "../showcaseLabels";
import { SHOP_ITEMS } from "../itemCatalog";
import { ELEMENTAL_BOW_COMPONENTS, ELEMENTAL_BOW_ITEM } from "../elementalBow";

// The authoritative 7×6 matrix from game/scripts/npc/npc_heroes_custom.txt.
const ROSTER: ShowcaseKit[] = [
    { heroName: "npc_dota_hero_windrunner", playerId: 0, abilities: ["archer_arrow", "archer_spread_shot", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_mirana", playerId: 1, abilities: ["archer_arrow", "archer_sniper_shot", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_drow_ranger", playerId: 2, abilities: ["archer_arrow", "archer_hook", "archer_locate", "archer_fade", "archer_scout_bird", "archer_grapple_volley"] },
    { heroName: "npc_dota_hero_clinkz", playerId: 3, abilities: ["archer_arrow", "archer_explosive_arrow", "archer_locate", "archer_fade", "archer_detonate", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_hoodwink", playerId: 4, abilities: ["archer_arrow", "archer_spread_shot_volley", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_medusa", playerId: 5, abilities: ["archer_arrow", "archer_explosive_arrow", "archer_locate", "archer_fade", "archer_detonate", "archer_grapple_volley"] },
    { heroName: "npc_dota_hero_sniper", playerId: 6, abilities: ["archer_arrow", "archer_sniper_shot_deadeye", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
];

describe("labelFor", () => {
    it("labels Shadow's Hook as the W slot (Carlos's example)", () => {
        expect(labelFor("npc_dota_hero_drow_ranger", "archer_hook", 1)).toEqual({
            className: "SHADOW",
            abilityName: "Hook",
            hotkey: "W",
        });
    });

    it("labels Shadow's Grapple Volley as the R slot", () => {
        expect(labelFor("npc_dota_hero_drow_ranger", "archer_grapple_volley", 5)).toEqual({
            className: "SHADOW",
            abilityName: "Grapple Volley",
            hotkey: "R",
        });
    });

    it("maps every hotkey slot 0..5 to Q,W,E,D,F,R", () => {
        expect(HOTKEY_BY_SLOT).toEqual(["Q", "W", "E", "D", "F", "R"]);
    });

    it("falls back to raw names for an unmapped hero/ability", () => {
        expect(labelFor("npc_dota_hero_unknown", "archer_mystery", 0)).toEqual({
            className: "npc_dota_hero_unknown",
            abilityName: "archer_mystery",
            hotkey: "Q",
        });
    });
});

describe("buildShowcasePlan", () => {
    it("produces exactly 42 steps for the 7-class roster (no gaps)", () => {
        expect(buildShowcasePlan(ROSTER)).toHaveLength(42);
    });

    it("covers all 42 class×slot cells with correct labels", () => {
        const plan = buildShowcasePlan(ROSTER);
        const seen = new Set(plan.map(s => `${s.heroName}#${s.slotIndex}`));
        expect(seen.size).toBe(42);
        const hook = plan.find(s => s.heroName === "npc_dota_hero_drow_ranger" && s.slotIndex === 1);
        expect(hook?.label).toEqual({ className: "SHADOW", abilityName: "Hook", hotkey: "W" });
        const ult = plan.find(s => s.heroName === "npc_dota_hero_drow_ranger" && s.slotIndex === 5);
        expect(ult?.label.abilityName).toBe("Grapple Volley");
    });

    it("preserves slot order 0..5 within each class", () => {
        const plan = buildShowcasePlan(ROSTER);
        const slots = plan.filter(s => s.playerId === 2).map(s => s.slotIndex);
        expect(slots).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it("skips ability names not in the display map (generic_hidden fillers)", () => {
        const plan = buildShowcasePlan([
            { heroName: "npc_dota_hero_windrunner", playerId: 0, abilities: ["archer_arrow", "generic_hidden", "archer_locate"] },
        ]);
        expect(plan.map(s => s.abilityName)).toEqual(["archer_arrow", "archer_locate"]);
        expect(plan.map(s => s.slotIndex)).toEqual([0, 2]);
    });

    it("every class display name is present in CLASS_DISPLAY", () => {
        for (const kit of ROSTER) expect(CLASS_DISPLAY[kit.heroName]).toBeDefined();
    });

    it("every ability across the roster is present in ABILITY_DISPLAY", () => {
        const all = new Set(ROSTER.flatMap(k => k.abilities));
        for (const a of all) expect(ABILITY_DISPLAY[a]).toBeDefined();
    });
});

describe("item showcase plan (US3)", () => {
    it("covers every catalog item + the fused Elemental Bow (no gaps)", () => {
        const shown = new Set(ITEM_SHOWCASE.map(e => e.internalName));
        // Every purchasable catalog item appears on camera.
        for (const item of SHOP_ITEMS) expect(shown.has(item.internalName)).toBe(true);
        // Plus the fused (non-purchasable) Elemental Bow.
        expect(shown.has(ELEMENTAL_BOW_ITEM)).toBe(true);
        // Spec 004: +3 solo bow steps (duplicate names) precede the fuse chain,
        // so 23 steps but still SHOP+1 distinct items.
        expect(ITEM_SHOWCASE).toHaveLength(SHOP_ITEMS.length + 4);
        expect(new Set(ITEM_SHOWCASE.map(e => e.internalName)).size).toBe(SHOP_ITEMS.length + 1);
    });

    it("leads with all three elemental bows firing their arrow (reviewer's headline ask)", () => {
        const first3 = ITEM_SHOWCASE.slice(0, 3);
        expect(first3.map(e => e.internalName)).toEqual([...ELEMENTAL_BOW_COMPONENTS]);
        expect(first3.map(e => e.procModifier)).toEqual([
            "modifier_burning_arrow",
            "modifier_frost_arrow",
            "modifier_lightning_arrow",
        ]);
        for (const e of first3) expect(e.kind).toBe("proc");
    });

    it("demonstrates the 3-bow fuse into the Elemental Bow", () => {
        const merge = ITEM_SHOWCASE.find(e => e.internalName === ELEMENTAL_BOW_ITEM);
        expect(merge?.kind).toBe("merge");
    });

    it("every proc/merge entry names the modifier it must land", () => {
        for (const e of ITEM_SHOWCASE) {
            if (e.kind === "proc" || e.kind === "merge") expect(e.procModifier).toBeTruthy();
        }
    });

    it("builds one labelled step per entry, caption = ITEM name · effect", () => {
        const plan = buildItemShowcasePlan();
        expect(plan).toHaveLength(ITEM_SHOWCASE.length);
        const phoenix = plan.find(s => s.internalName === "item_phoenix_shortbow");
        expect(phoenix?.label).toEqual({ className: "PHOENIX SHORTBOW", abilityName: "Burning Arrow", hotkey: "ITEM" });
    });

    it("itemLabelFor tags every step as an ITEM", () => {
        for (const e of ITEM_SHOWCASE) expect(itemLabelFor(e).hotkey).toBe("ITEM");
    });
});

describe("ITEM_SHOWCASE solo bow windows + fuse chain (spec 003 US2 · spec 004 US4)", () => {
    const CHAIN = [
        "item_phoenix_shortbow",
        "item_jotnar_warbow",
        "item_raiju_longbow",
        "item_elemental_bow",
        "item_burst_gem",
    ];
    const names = ITEM_SHOWCASE.map(e => e.internalName);
    // Chain start = the SECOND phoenix occurrence (first three entries are the
    // spec 004 solo windows).
    const chainStart = names.indexOf("item_phoenix_shortbow", 1);

    it("opens with the three solo bow steps, no keepInventory (clean per-bow dense windows)", () => {
        expect(names.slice(0, 3)).toEqual([...ELEMENTAL_BOW_COMPONENTS]);
        for (const e of ITEM_SHOWCASE.slice(0, 3)) {
            expect(e.kind).toBe("proc");
            expect(e.keepInventory).toBeUndefined();
        }
    });

    it("fuse chain intact after the solos: phoenix→jotnar→raiju→fuse→burst gem", () => {
        expect(chainStart).toBeGreaterThanOrEqual(3);
        expect(names.slice(chainStart, chainStart + 5)).toEqual(CHAIN);
    });

    it("keepInventory on exactly the 4 accumulating chain entries (chain phoenix clears solo leftovers)", () => {
        const keepers = ITEM_SHOWCASE.filter(e => e.keepInventory).map(e => e.internalName);
        expect(keepers).toEqual(["item_jotnar_warbow", "item_raiju_longbow", "item_elemental_bow", "item_burst_gem"]);
        expect(ITEM_SHOWCASE[chainStart].keepInventory).toBeUndefined();
    });

    it("burst gem directly follows the fused elemental bow (post-fuse purchase renders beside it)", () => {
        expect(names.indexOf("item_burst_gem")).toBe(names.indexOf(ELEMENTAL_BOW_ITEM) + 1);
    });

    it("chain never holds more than 6 concurrent items (inventory slots)", () => {
        // Simulates the runner's clear semantics: a non-keepInventory step
        // clears the bar before adding; merge collapses to the fused bow.
        let held = 0;
        let peak = 0;
        for (const e of ITEM_SHOWCASE) {
            held = e.keepInventory ? (e.kind === "merge" ? 1 : held + 1) : 1;
            peak = Math.max(peak, held);
        }
        expect(peak).toBeLessThanOrEqual(6);
    });

    it("catalog has 23 steps over 20 distinct items", () => {
        expect(ITEM_SHOWCASE).toHaveLength(23);
        expect(new Set(names).size).toBe(20);
    });
});
