/**
 * Single source of truth for the 19-item shop's metadata (name, cost, tab, tier).
 *
 * This is pure data (no engine calls) so it can be unit-tested directly against
 * `docs/research/original-dossier.md`'s item table — in particular the dossier's
 * explicit claim of "exactly 19 purchasable items" and the 3 cut items that must
 * NOT appear here (Golem Belt Buckle / Nix Tome / Blade of Last Resort).
 *
 * KV definitions in `game/scripts/npc/npc_items_custom.txt` are the executable
 * source of truth for the engine; this table is kept in sync by hand and is
 * primarily a design/test artifact plus a name-constants module for TS code
 * that needs to look up item internal names (e.g. the arrow-hit pipeline).
 */

export type ShopTab = "consumables" | "attributes" | "weapons_armor" | "misc" | "basics" | "artifacts";

export interface ShopItem {
    /** Internal Dota item name, matches the KV entry key. */
    internalName: string;
    displayName: string;
    tab: ShopTab;
    /** Gold cost of the final effect item (not the recipe, if any). */
    cost: number;
    /** Cost of the recipe component, for items built via a recipe. */
    recipeCost?: number;
    notes: string;
}

export const SHOP_ITEMS: readonly ShopItem[] = [
    { internalName: "item_archer_ward", displayName: "Ward", tab: "consumables", cost: 100, notes: "Placeable, gives sight, lasts 5 minutes." },
    { internalName: "item_swap_gem", displayName: "Swap Gem", tab: "attributes", cost: 300, notes: "Active: swap location with targeted player." },
    { internalName: "item_sacrificial_gem", displayName: "Sacrificial Gem", tab: "attributes", cost: 300, notes: "Active Blood Shield: sacrifice HP for temporary armor." },
    { internalName: "item_burst_gem", displayName: "Burst Gem", tab: "attributes", cost: 300, notes: "Active Burst: temporary movement speed." },
    { internalName: "item_pull_gem", displayName: "Pull Gem", tab: "attributes", cost: 300, notes: "Active: pull targeted player toward you." },
    { internalName: "item_vision_gem", displayName: "Vision Gem", tab: "attributes", cost: 300, notes: "Active Improved Sight: extends day/night vision." },
    { internalName: "item_reinforced_bow", displayName: "Reinforced Bow", tab: "weapons_armor", cost: 750, notes: "Passive flat arrow damage bonus." },
    { internalName: "item_lifesteal_mask", displayName: "Lifesteal Mask", tab: "weapons_armor", cost: 700, notes: "Passive 10% lifesteal on arrow hits." },
    { internalName: "item_marksmans_luck", displayName: "Marksman's Luck", tab: "weapons_armor", cost: 600, notes: "Stacking crit chance + crit damage, 3 upgrade tiers (600/1200/1800g)." },
    { internalName: "item_dual_arrows", displayName: "Dual Arrows", tab: "weapons_armor", cost: 300, notes: "Passive Double Shot: every 4th arrow fires an extra, reduced-damage arrow." },
    { internalName: "item_mana_siphon", displayName: "Mana Siphon", tab: "weapons_armor", cost: 300, notes: "Passive: chance to steal mana on hit + mana regen." },
    { internalName: "item_astral_compass", displayName: "Astral Compass", tab: "weapons_armor", cost: 300, notes: "Passive Starfall: every 3rd arrow-hit calls down a star for extra damage + mana regen." },
    { internalName: "item_elven_boots", displayName: "Elven Boots", tab: "misc", cost: 300, notes: "+ movement speed (component)." },
    { internalName: "item_eagle_eye", displayName: "Eagle Eye", tab: "misc", cost: 150, notes: "Passive true sight vs invisible units/wards; drops on death." },
    { internalName: "item_welling_boots", displayName: "Welling Boots", tab: "basics", cost: 600, recipeCost: 300, notes: "+ move speed, + health." },
    { internalName: "item_enchanted_boots", displayName: "Enchanted Boots", tab: "basics", cost: 800, recipeCost: 500, notes: "+ move speed (rare tier)." },
    { internalName: "item_phoenix_shortbow", displayName: "Phoenix Shortbow", tab: "artifacts", cost: 1000, recipeCost: 250, notes: "Fire arrows: passive chance to apply burn DoT." },
    { internalName: "item_jotnar_warbow", displayName: "Jötnar's Warbow", tab: "artifacts", cost: 1000, recipeCost: 250, notes: "Frost arrows: passive chance to slow." },
    { internalName: "item_raiju_longbow", displayName: "Raiju's Longbow", tab: "artifacts", cost: 1000, recipeCost: 250, notes: "Lightning arrows: passive chance to speed arrow + reduce enemy armor." },
] as const;

/**
 * Upgrade tiers of a catalog item: separately purchasable KV entries
 * (npc_items_custom.txt, listed in scripts/shops.txt) that the dossier counts
 * as ONE item with 3 tiers, so they are NOT part of the "exactly 19" list.
 *
 * They still must resolve by name: without them ShopPurchaseGuard's
 * `resolvePurchasedShopItem` returned undefined for tier 2/3 buys and the
 * shop-zone rule never fired — the two most expensive weapons in the game were
 * buyable from anywhere on the map (adversarial review, 2026-07).
 *
 * Kept out of SHOP_ITEMS because that list is also the "one showcase/quality
 * gate/bot-build entry per item" contract (lib/showcaseLabels.ts,
 * systems/qualityGate/itemChecks.ts, bots/shopBrain.ts) — a tier is the same
 * item, demonstrated once.
 */
export const UPGRADE_TIER_ITEMS: readonly ShopItem[] = [
    { internalName: "item_marksmans_luck_2", displayName: "Marksman's Luck (Tier 2)", tab: "weapons_armor", cost: 1200, recipeCost: 600, notes: "Upgrade tier 2: higher crit chance + crit damage. Builds from Marksman's Luck + 600g recipe." },
    { internalName: "item_marksmans_luck_3", displayName: "Marksman's Luck (Tier 3)", tab: "weapons_armor", cost: 1800, recipeCost: 600, notes: "Upgrade tier 3: highest crit chance + crit damage. Builds from tier 2 + 600g recipe." },
] as const;

/** Everything a player can actually buy = catalog items + their upgrade tiers. */
export const ALL_PURCHASABLE_ITEMS: readonly ShopItem[] = [...SHOP_ITEMS, ...UPGRADE_TIER_ITEMS];

/** Items with full localization in the recovered public mirror but never wired into the shop KV — must stay excluded. */
export const CUT_ITEMS = ["item_health_amulet", "item_mana_talisman", "item_suduko_blade"] as const;

export function findShopItem(internalName: string): ShopItem | undefined {
    return ALL_PURCHASABLE_ITEMS.find(i => i.internalName === internalName);
}

/**
 * Resolves a just-purchased internal item name (as reported by the engine's
 * `dota_item_purchased` game event) back to its shop-catalog entry, and the
 * gold amount that particular purchase actually cost — handling recipe
 * pieces, not just final items.
 *
 * Recipe KV entries follow the `item_recipe_<suffix>` naming convention seen
 * throughout `game/scripts/npc/npc_items_custom.txt` (e.g.
 * `item_recipe_welling_boots` builds `item_welling_boots`), so a recipe
 * purchase is resolved by re-deriving the final item's name and using its
 * `recipeCost`. Used by `systems/shopPurchaseGuard.ts` (design spec Phase 8
 * gap: "Shop-zone purchase enforcement").
 */
export function resolvePurchasedShopItem(purchasedInternalName: string): { item: ShopItem; cost: number } | undefined {
    const direct = findShopItem(purchasedInternalName);
    if (direct) return { item: direct, cost: direct.cost };

    const RECIPE_PREFIX = "item_recipe_";
    if (purchasedInternalName.startsWith(RECIPE_PREFIX)) {
        const finalItemName = "item_" + purchasedInternalName.slice(RECIPE_PREFIX.length);
        const recipeTarget = findShopItem(finalItemName);
        if (recipeTarget?.recipeCost !== undefined) {
            return { item: recipeTarget, cost: recipeTarget.recipeCost };
        }
    }

    return undefined;
}
