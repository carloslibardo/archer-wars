/**
 * Pure eligibility rules for the center shop zone (design spec §1: "physical zone
 * at map center, always visible and exposed — deliberate ambush bait").
 *
 * Kept engine-independent so the "must be standing in the zone + have enough
 * gold" rule is directly unit-testable. The engine-facing wiring lives in
 * `systems/shopZone.ts`.
 */

export interface PurchaseCheckInput {
    insideShopZone: boolean;
    gold: number;
    cost: number;
}

export function canPurchase(input: PurchaseCheckInput): boolean {
    return input.insideShopZone && input.gold >= input.cost;
}

export function denialReason(input: PurchaseCheckInput): "not_in_zone" | "insufficient_gold" | undefined {
    if (!input.insideShopZone) return "not_in_zone";
    if (input.gold < input.cost) return "insufficient_gold";
    return undefined;
}

/** Total gold required to fully build a recipe-based item (recipe + final item cost). */
export function totalRecipeCost(recipeCost: number, itemCost: number): number {
    return recipeCost + itemCost;
}
