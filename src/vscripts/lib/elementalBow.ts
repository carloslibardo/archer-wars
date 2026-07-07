/**
 * Elemental Bow fusion — pure decision logic (no engine calls, unit-tested).
 *
 * Design (2026-07-07 playtest ask): owning ALL THREE elemental artifact bows
 * (Phoenix Shortbow / Jötnar's Warbow / Raiju's Longbow) fuses them into one
 * Elemental Bow. Each arrow hit then has a single proc roll; on proc it
 * unleashes ONE random element — and sometimes ALL THREE at once.
 *
 * The engine halves live elsewhere: `systems/shopPurchase.ts` performs the
 * inventory swap after a buy, and `lib/arrowHitPipeline.ts` maps the elements
 * returned by `rollElementalProcs` onto the same burn/frost/lightning effects
 * the individual bows apply.
 */

export const ELEMENTAL_BOW_COMPONENTS = [
    "item_phoenix_shortbow",
    "item_jotnar_warbow",
    "item_raiju_longbow",
] as const;

export const ELEMENTAL_BOW_ITEM = "item_elemental_bow";

export type Element = "fire" | "frost" | "lightning";
export const ALL_ELEMENTS: readonly Element[] = ["fire", "frost", "lightning"];

/** True when the owned-item list contains every component bow. */
export function shouldMergeElementalBow(ownedItemNames: readonly string[]): boolean {
    return ELEMENTAL_BOW_COMPONENTS.every(name => ownedItemNames.includes(name));
}

export interface ElementalRolls {
    /** 0-100: compared against procChance — below it, the arrow procs. */
    procRoll: number;
    /** 0-100: compared against allChance — below it, ALL elements fire. */
    allRoll: number;
    /** 0-1: picks which single element fires when not an all-proc. */
    pickRoll: number;
}

/**
 * Resolves one arrow hit's elemental outcome. Returns the elements to apply:
 * empty (no proc), a single random element, or all three.
 */
export function rollElementalProcs(
    rolls: ElementalRolls,
    procChance: number,
    allChance: number,
): Element[] {
    if (rolls.procRoll >= procChance) return [];
    if (rolls.allRoll < allChance) return [...ALL_ELEMENTS];
    const index = Math.min(ALL_ELEMENTS.length - 1, Math.floor(rolls.pickRoll * ALL_ELEMENTS.length));
    return [ALL_ELEMENTS[index]];
}
