import { findShopItem } from "../lib/itemCatalog";
import { heroForPlayer } from "../lib/heroResolve";
import { canPurchase, purchaseConfirmationMessage } from "../lib/shopEligibility";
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
 *
 * HERO RESOLUTION: this MUST go through `heroForPlayer`, not
 * `PlayerResource.GetSelectedHeroEntity`. Archer Wars force-spawns everyone
 * (SetCustomGameForceHero) with zero hero-selection time and re-classes
 * in-game via ClassSelect's CreateHeroForPlayer path, both of which leave the
 * player with an ASSIGNED-but-not-SELECTED hero — so GetSelectedHeroEntity is
 * nil for those players and the buy would silently no-op before spending gold
 * or granting the item (root cause of the 2026-07-06 playtest: "buy Ward,
 * nothing appears in inventory"). `heroForPlayer` falls back to the assigned
 * hero and finally a HeroList scan, matching the rest of the codebase.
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

        const hero = heroForPlayer(playerId);
        if (!hero || hero.IsNull()) return;

        const eligible = canPurchase({
            insideShopZone: this.shopZone.isPlayerInside(playerId),
            gold: PlayerResource.GetGold(playerId),
            cost: item.cost,
        });
        if (!eligible) return;

        PlayerResource.SpendGold(playerId, item.cost, ModifyGoldReason.PURCHASE_ITEM);
        hero.AddItemByName(item.internalName);

        // Purchase confirmation — many custom items are passive procs
        // (Dual Arrows, Mana Siphon, the elemental bows, ...) whose only other
        // in-world sign is the inventory icon. FFA teams are single-player
        // (GameMode FFA_TEAMS), so a team-scoped message reaches only the buyer.
        GameRules.SendCustomMessage(purchaseConfirmationMessage(item.displayName), hero.GetTeamNumber(), 0);
    }
}
