/**
 * Which abilities a base hero brings along that our KV never asked for.
 *
 * Every archer OVERRIDES A BASE HERO IN PLACE, so `Ability1..Ability6` replace
 * the base hero's six spell slots and nothing else. Anything the base hero owns
 * outside those slots is inherited silently. The 2026-07-20 VM ability-slot
 * dump (`[VMDIAG] slot`) showed exactly what survives:
 *
 *   - `special_bonus_*`   — the stock talent tree, present but at LEVEL 0.
 *     Archer Wars has no talent UI and `autoLevelPlan` only reaches the six
 *     archer slots, so these can never be picked. Inert; leave them alone.
 *   - `ability_capture`, `abyssal_underlord_portal_warp`, `twin_gate_portal_warp`,
 *     `ability_lamp_use` — stock map mechanics the engine grants every hero, at
 *     level 1. Harmless here because this map has no outposts, portals, twin
 *     gates or lamps for them to target. Leave them alone.
 *   - **Innates**, at LEVEL 1 and fully functional: `windrunner_tailwind` on
 *     Assault, `clinkz_infernal_shred` on Demolitionist. These are real stock
 *     powers on a supposedly skillshot-only archer, and they are the reason
 *     this module exists.
 *
 * The strip is deliberately expressed as "remove what we cannot account for"
 * rather than a denylist of known innates: three of the seven classes are
 * tier-locked and never spawned in that smoke, so their innates were never
 * observed. A denylist would silently miss them; this predicate cannot.
 */

/** Stock map-mechanic abilities the engine grants every hero. Inert on this map. */
export const STOCK_MAP_ABILITIES: readonly string[] = [
    "ability_capture",
    "abyssal_underlord_portal_warp",
    "twin_gate_portal_warp",
    "ability_lamp_use",
];

/** Talent entries are all prefixed by Dota convention. */
const TALENT_PREFIX = "special_bonus";

/** Our own abilities all share this prefix. */
const ARCHER_PREFIX = "archer_";

/**
 * True when `abilityName` is an inherited base-hero power that Archer Wars
 * never intended the class to have — i.e. it is not ours, not a talent, and
 * not one of the inert stock map abilities.
 */
export function isInheritedAbility(abilityName: string): boolean {
    if (abilityName === "") return false;
    if (abilityName.startsWith(ARCHER_PREFIX)) return false;
    if (abilityName.startsWith(TALENT_PREFIX)) return false;
    if (STOCK_MAP_ABILITIES.includes(abilityName)) return false;
    return true;
}
