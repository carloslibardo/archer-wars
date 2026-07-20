import { findShopItem } from "../lib/itemCatalog";
import { heroForPlayer } from "../lib/heroResolve";
import { canPurchase, purchaseConfirmationMessage } from "../lib/shopEligibility";
import {
    ELEMENTAL_BOW_COMPONENTS,
    ELEMENTAL_BOW_ITEM,
    shouldMergeElementalBow,
} from "../lib/elementalBow";
import { ShopZone } from "./shopZone";
import { validationLedger } from "./validationLedger";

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
    /**
     * Always true in normal play. The publish quality gate flips it false while
     * it proc-tests each elemental bow individually — otherwise a mid-retry
     * interleave of the bow effect loops leaves all 3 bows owned at once and
     * this auto-fuses them BEFORE their individual tests run (consuming the
     * component the next effect step expects). The gate re-enables it for its
     * explicit merge step. See systems/qualityGate/qualityGate.ts.
     */
    public autoMergeEnabled = true;

    constructor(private readonly shopZone: ShopZone) {
        CustomGameEventManager.RegisterListener("archer_wars_shop_buy_request", (_userId, event) =>
            this.onBuyRequest(event.PlayerID, event.itemName),
        );
    }

    // Public (was private) so the publish quality gate (systems/qualityGate/
    // qualityGate.ts, tools-only) can call the REAL buy handler directly for
    // every catalog item instead of faking a client CustomGameEvent — no
    // behavior change, access-modifier-only.
    public onBuyRequest(playerId: PlayerID, itemName: string): void {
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

        // Grant FIRST, charge only on success: AddItemByName returns nil when
        // the hero has no free inventory slot, and the old order charged the
        // gold anyway (silent loss, no item, no message).
        const granted = hero.AddItemByName(item.internalName);
        if (!granted || granted.IsNull()) {
            GameRules.SendCustomMessage("No free inventory slot — purchase cancelled.", hero.GetTeamNumber(), 0);
            return;
        }
        PlayerResource.SpendGold(playerId, item.cost, ModifyGoldReason.PURCHASE_ITEM);

        // Purchase confirmation — many custom items are passive procs
        // (Dual Arrows, Mana Siphon, the elemental bows, ...) whose only other
        // in-world sign is the inventory icon. FFA teams are single-player
        // (GameMode FFA_TEAMS), so a team-scoped message reaches only the buyer.
        GameRules.SendCustomMessage(purchaseConfirmationMessage(item.displayName), hero.GetTeamNumber(), 0);

        if (this.autoMergeEnabled) this.tryMergeElementalBow(hero);
    }

    /**
     * Elemental Bow fusion (2026-07-07 playtest ask): owning all three
     * elemental artifact bows fuses them into one Elemental Bow that procs a
     * random element per arrow — sometimes all three (lib/elementalBow.ts +
     * lib/arrowHitPipeline.ts). Runs after every buy; the swap frees two
     * inventory slots, so it can never fail for space.
     */
    /**
     * Showcase-only (spec 002 US3): run the elemental-bow fuse over a hero that
     * already holds the 3 component bows, without routing through the shop-zone
     * gold gate. Same genuine fuse logic every buy triggers — the item showcase
     * uses it to demonstrate the fuse on camera.
     */
    public fuseElementalBowsForShowcase(hero: CDOTA_BaseNPC_Hero): void {
        this.tryMergeElementalBow(hero);
    }

    private tryMergeElementalBow(hero: CDOTA_BaseNPC_Hero): void {
        const components = ELEMENTAL_BOW_COMPONENTS
            .map(name => hero.FindItemInInventory(name))
            .filter((i): i is CDOTA_Item => i !== undefined && !i.IsNull());
        if (!shouldMergeElementalBow(components.map(i => i.GetAbilityName()))) return;

        for (const componentItem of components) {
            hero.RemoveItem(componentItem);
        }
        hero.AddItemByName(ELEMENTAL_BOW_ITEM);
        // Coverage ledger (validation recording only, no-op otherwise): the fused
        // artifact is acquired through a different path than a shop buy, so record
        // it explicitly or the recording can never show item_elemental_bow.
        validationLedger.observeItemBought(hero.GetPlayerOwnerID(), ELEMENTAL_BOW_ITEM, GameRules.GetGameTime());
        GameRules.SendCustomMessage(
            "Your bows fuse into the <font color='#e8c477'>Elemental Bow</font> — fire, frost and lightning in one string.",
            hero.GetTeamNumber(),
            0,
        );
    }
}
