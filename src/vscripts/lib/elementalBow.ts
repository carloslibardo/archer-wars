/**
 * Elemental Bow fusion — pure decision logic (no engine calls, unit-tested).
 *
 * Design (2026-07-07 playtest ask): owning ALL THREE elemental artifact bows
 * (Phoenix Shortbow / Jötnar's Warbow / Raiju's Longbow) fuses them into one
 * Elemental Bow. Each arrow hit then has a single proc roll; on proc it
 * unleashes ONE random element — and sometimes ALL THREE at once.
 *
 * The engine halves live elsewhere: `systems/shopPurchase.ts` performs the
 * inventory swap after a buy; `lib/elementalVisuals.ts` rolls each cast's
 * elemental proc and `lib/arrowHitPipeline.ts` applies the rolled elements.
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

