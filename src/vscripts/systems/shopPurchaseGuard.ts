import { resolvePurchasedShopItem } from "../lib/itemCatalog";
import { heroForPlayer } from "../lib/heroResolve";
import { refundDecision } from "../lib/shopRefund";
import { ShopZone } from "./shopZone";

/**
 * Enforces the design spec's "physical zone at map center... deliberate
 * ambush bait" rule for the 19-item custom shop: a purchase of any of those
 * items (or a recipe piece that builds one) made while the buyer is standing
 * outside `ShopZone` gets silently refunded and removed.
 *
 * This is a detect-and-refund gate, not a hard prevention — the engine's
 * `dota_item_purchased` game event fires *after* gold has already been spent
 * and the item has already been added to the hero's inventory, so there is
 * no earlier hook available to reject the purchase outright. Refunding gold
 * + removing the item within the same tick is the standard Dota modding
 * pattern for this (see e.g. server-side "restricted item" implementations).
 *
 * The Panorama shop panel (`panorama/shopPanel.ts`) additionally disables its
 * own buy affordance while the local player is out of the zone, so this
 * server-side guard is normally a backstop against buying the item from
 * Dota's native default shop UI while away from the zone, not the primary
 * way players discover the restriction.
 */
export class ShopPurchaseGuard {
    constructor(private readonly shopZone: ShopZone) {
        ListenToGameEvent("dota_item_purchased", event => this.onItemPurchased(event), undefined);
    }

    private onItemPurchased(event: DotaItemPurchasedEvent): void {
        const resolved = resolvePurchasedShopItem(event.itemname);
        if (!resolved) return; // not one of the 19 gated items or a recipe piece of one

        if (this.shopZone.isPlayerInside(event.PlayerID)) return; // legitimate in-zone purchase

        // heroForPlayer, not GetSelectedHeroEntity: this game's force-hero +
        // re-class flow leaves many players with an assigned-but-not-selected
        // hero (see systems/shopPurchase.ts + lib/heroResolve.ts).
        const hero = heroForPlayer(event.PlayerID);
        if (!hero || hero.IsNull()) return;

        // A recipe purchase has ALREADY combined by the time this event fires:
        // the recipe name is gone from the inventory and the BUILT item is
        // there instead, so looking up event.itemname found nothing and the
        // player kept the upgrade plus the refund. lib/shopRefund.ts decides
        // which name to pull.
        const decision = refundDecision(event.itemname, resolved, false);
        if (decision.removeItemName !== undefined) {
            const purchasedItem = hero.FindItemInInventory(decision.removeItemName);
            if (purchasedItem) hero.RemoveItem(purchasedItem);
        }

        PlayerResource.ModifyGold(event.PlayerID, decision.refundGold, true, ModifyGoldReason.UNSPECIFIED);

        print(
            `ShopPurchaseGuard: denied out-of-zone purchase of '${event.itemname}' ` +
                `(${resolved.item.displayName}) for player ${event.PlayerID}, removed ` +
                `'${decision.removeItemName}', refunded ${decision.refundGold}g`,
        );
    }
}
