/**
 * Pure label + plan layer for the skill showcase (systems/skillShowcase.ts,
 * tools-only). Maps the LIVE ability bar (hero unit name + ability internal
 * name + slot index) to the on-screen caption a viewer reads, and enumerates
 * the full per-class cast plan. No engine globals — vitest imports this
 * directly (mirrors lib/elementalBow.ts / systems/qualityGate/effectChecks.ts).
 *
 * Labels are DERIVED from the ability bar, not a hand-kept class table, so a
 * future kit reshuffle can't silently produce a stale caption (spec FR-013):
 * the only literals are the two display-name maps + the hotkey-by-slot list.
 */

/** Dota default ability hotkeys for Ability1..Ability6 (index 0..5). */
export const HOTKEY_BY_SLOT: readonly string[] = ["Q", "W", "E", "D", "F", "R"];

/** Hero unit name -> Archer Wars class display name (see npc_heroes_custom.txt / hud.xml class cards). */
export const CLASS_DISPLAY: Record<string, string> = {
    npc_dota_hero_windrunner: "ASSAULT",
    npc_dota_hero_mirana: "SNIPER",
    npc_dota_hero_drow_ranger: "SHADOW",
    npc_dota_hero_clinkz: "DEMOLITIONIST",
    npc_dota_hero_hoodwink: "RANGER",
    npc_dota_hero_medusa: "TRAPPER",
    npc_dota_hero_sniper: "DEADEYE",
};

/** Ability internal name -> human-readable name for the caption. */
export const ABILITY_DISPLAY: Record<string, string> = {
    archer_arrow: "Arrow",
    archer_spread_shot: "Spread Shot",
    archer_sniper_shot: "Sniper Shot",
    archer_spread_shot_volley: "Volley",
    archer_sniper_shot_deadeye: "Deadeye Snipe",
    archer_hook: "Hook",
    archer_explosive_arrow: "Explosive Arrow",
    archer_locate: "Locate",
    archer_fade: "Fade",
    archer_scout_bird: "Scout Bird",
    archer_detonate: "Detonate",
    archer_holy_arrow: "Holy Arrow",
    archer_grapple_volley: "Grapple Volley",
};

export interface CastLabel {
    className: string;
    abilityName: string;
    hotkey: string;
}

export function labelFor(heroName: string, abilityName: string, slotIndex: number): CastLabel {
    return {
        className: CLASS_DISPLAY[heroName] ?? heroName,
        abilityName: ABILITY_DISPLAY[abilityName] ?? abilityName,
        hotkey: HOTKEY_BY_SLOT[slotIndex] ?? "?",
    };
}

export interface ShowcaseKit {
    heroName: string;
    playerId: number;
    abilities: string[];
}

export interface ShowcaseStep {
    playerId: number;
    heroName: string;
    abilityName: string;
    slotIndex: number;
    label: CastLabel;
}

/**
 * One step per (kit, slot) in kit order, slots 0..5 ascending. Ability names
 * absent from ABILITY_DISPLAY (generic_hidden fillers etc.) are skipped, but
 * the surviving steps keep their true slot index so the hotkey label is right.
 */
export function buildShowcasePlan(kits: readonly ShowcaseKit[]): ShowcaseStep[] {
    const steps: ShowcaseStep[] = [];
    for (const kit of kits) {
        for (let slotIndex = 0; slotIndex < kit.abilities.length; slotIndex++) {
            const abilityName = kit.abilities[slotIndex];
            if (!(abilityName in ABILITY_DISPLAY)) continue;
            steps.push({
                playerId: kit.playerId,
                heroName: kit.heroName,
                abilityName,
                slotIndex,
                label: labelFor(kit.heroName, abilityName, slotIndex),
            });
        }
    }
    return steps;
}

// ===========================================================================
// Item showcase (spec 002 US3) — watchable, labelled item-effect pass that
// runs AFTER the 42-cell skill pass. The skills exercise proves class kits ON
// CAMERA; the quality gate proves every item's effect in LOGS (pass=94). This
// closes the last gap the 2026-07-11 review left: item effects — above all the
// elemental bows firing burning/frost/lightning arrows — shown on camera with
// the same caster-framed label treatment as the skills.
//
// `className` here is the ITEM name (upper-cased) and `effectName` is what the
// viewer sees fire, so the shared caption panel reads e.g.
// "PHOENIX SHORTBOW · Burning Arrow". Pure data + plan — engine drive lives in
// systems/itemShowcase.ts; this layer is unit-tested like the skill plan above.
// ===========================================================================

/**
 * How the item's effect is triggered on camera:
 * - `proc`        — carrier fires an arrow at the victim; the on-hit bow proc
 *                   lands (force-procced in showcase mode so it always shows).
 * - `merge`       — carrier owns all 3 component bows; they fuse into the
 *                   Elemental Bow, then one arrow shows the combined proc.
 * - `active-unit` — item cast on the victim (Pull/Swap Gem).
 * - `active-self` — item cast no-target on the carrier (Burst/Sacrificial/
 *                   Vision Gem).
 * - `active-ground` — item cast on the ground beside the carrier (Ward).
 * - `counter`     — payoff fires on the Nth arrow; primed to fire on the next
 *                   shot (Dual Arrows every 4th, Astral Compass every 3rd hit).
 * - `stat`        — passive stat bonus with no particle; equipped + labelled
 *                   honestly (no fake effect), effect proven in the quality gate.
 */
export type ItemShowcaseKind = "proc" | "merge" | "active-unit" | "active-self" | "active-ground" | "counter" | "stat";

export interface ItemShowcaseEntry {
    internalName: string;
    /** Upper-cased item name shown large in the caption. */
    className: string;
    /** What fires on camera (the caption's second line). */
    effectName: string;
    kind: ItemShowcaseKind;
    /** For `proc`/`merge`: the modifier the victim must gain to count as shown. */
    procModifier?: string;
    /** For `counter`: the KV special that holds the "every Nth" cadence. */
    primeSpecial?: string;
    /**
     * Spec 003 fuse chain: this step does NOT clear the carrier's inventory
     * first, so the HUD bar visibly accumulates — 3 bow icons, then the fuse
     * collapses them to 1, then Burst Gem renders beside the fused bow. Set on
     * exactly the 5 chain entries (3 bows, merge, burst gem).
     */
    keepInventory?: true;
}

/**
 * Curated item showcase order. All 19 catalog items + the fused Elemental Bow
 * (20 entries) so every item name appears labelled on camera; the visible-
 * effect items (elemental bows, gems, counters, ward) fire their effect, the
 * pure-stat items flash their name + stat honestly (proven in the quality gate,
 * no particle to fake). Elemental bows lead — the reviewer's headline ask.
 */
/**
 * Leftover showcase buffs that visually pollute a framed duel shot (persistent
 * Locate ring, Fade ghosting, scout bird). Stripped from actor + victim before
 * every skill cast and item step. Shared by skillShowcase + itemShowcase.
 */
export const CLUTTER_MODIFIERS: readonly string[] = ["modifier_archer_locate", "modifier_archer_fade", "modifier_archer_scout_bird"];

/**
 * Duel pad centre for BOTH showcase passes, offset from the arena centre
 * [0,0]: the centre gold ring has a monument/obelisk that occludes any unit
 * standing on it (spec 003 frame reviews: run 20260712T182919Z hid the item
 * carrier; run 20260712T184457Z hid the SHADOW caster during Hook). 600u
 * south is flat, ruin-free field; actor west / victim east so the follow
 * camera frames the pair around x≈0.
 */
export const SHOWCASE_DUEL_PAD = { x: -250, y: -600 } as const;

export const ITEM_SHOWCASE: readonly ItemShowcaseEntry[] = [
    // Spec 004 solo bow windows: each bow demonstrated ALONE (no keepInventory
    // → bar cleared first) so the dense-frame review grades that bow's arrow
    // projectile + victim status FX without another bow's precedence masking
    // it (fused > fire > frost > lightning would paint jötnar's window with
    // phoenix's fire arrow inside the accumulating chain below).
    { internalName: "item_phoenix_shortbow", className: "PHOENIX SHORTBOW", effectName: "Burning Arrow", kind: "proc", procModifier: "modifier_burning_arrow" },
    { internalName: "item_jotnar_warbow", className: "JÖTNAR'S WARBOW", effectName: "Frost Arrow", kind: "proc", procModifier: "modifier_frost_arrow" },
    { internalName: "item_raiju_longbow", className: "RAIJU'S LONGBOW", effectName: "Lightning Arrow", kind: "proc", procModifier: "modifier_lightning_arrow" },
    // Fuse chain (spec 003 FR-004): icons accumulate 3 → fuse to 1 → Burst Gem
    // beside it. Chain phoenix has NO keepInventory so it clears the solo
    // leftovers; jotnar/raiju/merge/burst keep the bar to accumulate.
    { internalName: "item_phoenix_shortbow", className: "PHOENIX SHORTBOW", effectName: "Burning Arrow", kind: "proc", procModifier: "modifier_burning_arrow" },
    { internalName: "item_jotnar_warbow", className: "JÖTNAR'S WARBOW", effectName: "Frost Arrow", kind: "proc", procModifier: "modifier_frost_arrow", keepInventory: true },
    { internalName: "item_raiju_longbow", className: "RAIJU'S LONGBOW", effectName: "Lightning Arrow", kind: "proc", procModifier: "modifier_lightning_arrow", keepInventory: true },
    { internalName: "item_elemental_bow", className: "ELEMENTAL BOW", effectName: "Elemental Arrow (fused)", kind: "merge", procModifier: "modifier_burning_arrow", keepInventory: true },
    // Burst Gem rides the fuse chain: bought right after the fuse WITHOUT
    // clearing, so its icon renders beside the fused bow (spec 003 FR-004).
    { internalName: "item_burst_gem", className: "BURST GEM", effectName: "Burst Speed", kind: "active-self", keepInventory: true },
    { internalName: "item_pull_gem", className: "PULL GEM", effectName: "Pull", kind: "active-unit" },
    { internalName: "item_swap_gem", className: "SWAP GEM", effectName: "Swap Location", kind: "active-unit" },
    { internalName: "item_sacrificial_gem", className: "SACRIFICIAL GEM", effectName: "Blood Shield", kind: "active-self" },
    { internalName: "item_vision_gem", className: "VISION GEM", effectName: "Improved Sight", kind: "active-self" },
    { internalName: "item_archer_ward", className: "ARCHER WARD", effectName: "Vision Ward", kind: "active-ground" },
    { internalName: "item_dual_arrows", className: "DUAL ARROWS", effectName: "Double Shot (every 4th)", kind: "counter", primeSpecial: "hits_needed" },
    { internalName: "item_astral_compass", className: "ASTRAL COMPASS", effectName: "Starfall (every 3rd)", kind: "counter", primeSpecial: "hits_needed" },
    { internalName: "item_reinforced_bow", className: "REINFORCED BOW", effectName: "+Arrow Damage", kind: "stat" },
    { internalName: "item_marksmans_luck", className: "MARKSMAN'S LUCK", effectName: "Crit Chance", kind: "stat" },
    { internalName: "item_lifesteal_mask", className: "LIFESTEAL MASK", effectName: "+Lifesteal", kind: "stat" },
    { internalName: "item_mana_siphon", className: "MANA SIPHON", effectName: "Mana Steal", kind: "stat" },
    { internalName: "item_elven_boots", className: "ELVEN BOOTS", effectName: "+Move Speed", kind: "stat" },
    { internalName: "item_welling_boots", className: "WELLING BOOTS", effectName: "+Speed +Health", kind: "stat" },
    { internalName: "item_enchanted_boots", className: "ENCHANTED BOOTS", effectName: "+Move Speed", kind: "stat" },
    { internalName: "item_eagle_eye", className: "EAGLE EYE", effectName: "True Sight", kind: "stat" },
];

export interface ItemShowcaseStep extends ItemShowcaseEntry {
    label: CastLabel;
}

/** Caption for one item step. `hotkey` field reused as an "ITEM" tag by the shared panel. */
export function itemLabelFor(entry: ItemShowcaseEntry): CastLabel {
    return { className: entry.className, abilityName: entry.effectName, hotkey: "ITEM" };
}

/** Full item showcase plan in ITEM_SHOWCASE order (elemental bows first). */
export function buildItemShowcasePlan(): ItemShowcaseStep[] {
    return ITEM_SHOWCASE.map(entry => ({ ...entry, label: itemLabelFor(entry) }));
}
