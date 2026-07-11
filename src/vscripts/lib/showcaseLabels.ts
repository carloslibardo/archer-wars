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
