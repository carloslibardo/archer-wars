import { findShopItem } from "../lib/itemCatalog";

/**
 * Bot shopping decisions (design spec §FSM states / SHOP). Build orders are
 * deliberately class-agnostic in v1 — boots + arrow damage benefit every
 * archer. Costs come from lib/itemCatalog (the same source the human shop
 * panel uses), and the actual purchase goes through the same
 * shop-zone/gold checks humans face (botAgent.shop mirrors
 * systems/shopPurchase.ts).
 */
export type ShoppingTier = "none" | "basic" | "full" | "fullActives";

export const BASIC_BUILD_ORDER: readonly string[] = ["item_welling_boots", "item_reinforced_bow"];

export const FULL_BUILD_ORDER: readonly string[] = [
    ...BASIC_BUILD_ORDER,
    "item_lifesteal_mask",
    "item_marksmans_luck",
    "item_dual_arrows",
    "item_phoenix_shortbow",
];

/** Unfair only: extends the full build with an active item (design spec §Difficulty model). */
export const FULL_ACTIVES_BUILD_ORDER: readonly string[] = [...FULL_BUILD_ORDER, "item_burst_gem"];

export interface PlannedPurchase {
    itemName: string;
    cost: number;
}

/** First unowned item in the tier's build order (bots save up; no skipping ahead). */
export function nextPurchase(owned: readonly string[], tier: ShoppingTier): PlannedPurchase | undefined {
    if (tier === "none") return undefined;
    const order = tier === "basic" ? BASIC_BUILD_ORDER : tier === "fullActives" ? FULL_ACTIVES_BUILD_ORDER : FULL_BUILD_ORDER;
    for (const itemName of order) {
        if (owned.includes(itemName)) continue;
        const item = findShopItem(itemName);
        if (!item) return undefined; // catalog drift — fail closed, covered by tests
        return { itemName, cost: item.cost };
    }
    return undefined;
}

export function shouldShop(gold: number, next: PlannedPurchase | undefined): boolean {
    return next !== undefined && gold >= next.cost;
}
