import { findShopItem } from "../lib/itemCatalog";
import { canPurchase } from "../lib/shopEligibility";
import { ShopZone } from "./shopZone";

/**
 * Server-side handler for the custom Panorama shop panel's "Buy" button
 * (`panorama/shopPanel.ts`). The panel already disables buying while the
 * local player is outside `ShopZone` (client-side UX), but the actual
 * gold-spend + item-grant only ever happens here, re-checking the same
 * `shopEligibility.canPurchase` rule server-side — the client can't be
 * trusted to enforce this on its own.
 *
 * Only final catalog items are buyable through this path (not recipe
 * pieces) — recipes stay a native-shop-only flow, still covered by
 * `ShopPurchaseGuard`'s refund backstop.
 */
export class ShopPurchase {
    constructor(private readonly shopZone: ShopZone) {
        CustomGameEventManager.RegisterListener("archer_wars_shop_buy_request", (_userId, event) =>
            this.onBuyRequest(event.PlayerID, event.itemName),
        );
    }

    private onBuyRequest(playerId: PlayerID, itemName: string): void {
        const item = findShopItem(itemName);
        if (!item) return;

        const hero = PlayerResource.GetSelectedHeroEntity(playerId);
        if (!hero || hero.IsNull()) return;

        const eligible = canPurchase({
            insideShopZone: this.shopZone.isPlayerInside(playerId),
            gold: PlayerResource.GetGold(playerId),
            cost: item.cost,
        });
        if (!eligible) return;

        PlayerResource.SpendGold(playerId, item.cost, ModifyGoldReason.PURCHASE_ITEM);
        hero.AddItemByName(item.internalName);
    }
}
