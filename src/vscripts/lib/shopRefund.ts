import type { ShopItem } from "./itemCatalog";

/**
 * What an out-of-zone purchase must give back (systems/shopPurchaseGuard.ts).
 *
 * The subtlety is recipes: `dota_item_purchased` reports the RECIPE name
 * (`item_recipe_marksmans_luck_2`), but the engine has already consumed the
 * recipe and its components and placed the BUILT item in the inventory by the
 * time the event fires. Looking the recipe name up in the inventory finds
 * nothing, so the old guard refunded the gold AND left the built item — a free
 * upgrade for buying out of zone. Remove the built item instead; the refund
 * stays the recipe cost, since the components were paid for separately (and
 * their own out-of-zone purchases were refunded by this same guard).
 *
 * Pure so both branches are unit-testable without the engine.
 */
export interface RefundDecision {
    /** Inventory item to remove; undefined = remove nothing. */
    removeItemName?: string;
    /** Gold to hand back. 0 = no refund. */
    refundGold: number;
}

const RECIPE_PREFIX = "item_recipe_";

export function refundDecision(
    purchasedName: string,
    resolved: { item: ShopItem; cost: number } | undefined,
    insideZone: boolean,
): RefundDecision {
    if (!resolved) return { refundGold: 0 };
    if (insideZone) return { refundGold: 0 };
    const removeItemName = purchasedName.startsWith(RECIPE_PREFIX)
        ? resolved.item.internalName
        : purchasedName;
    return { removeItemName, refundGold: resolved.cost };
}
