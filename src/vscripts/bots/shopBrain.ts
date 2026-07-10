import { findShopItem } from "../lib/itemCatalog";

/**
 * Bot shopping decisions (design spec §FSM states / SHOP). Build orders are
 * deliberately class-agnostic in v1 — boots + arrow damage benefit every
 * archer. Costs come from lib/itemCatalog (the same source the human shop
 * panel uses), and the actual purchase goes through the same
 * shop-zone/gold checks humans face (botAgent.shop mirrors
 * systems/shopPurchase.ts).
 */
export type ShoppingTier = "none" | "basic" | "full" | "fullActives" | "validation";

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

/**
 * Validation recording only (spec 001, tools-only): a deliberately BROAD build
 * that surfaces EVERY shop item on video — consumable active, procs, stats,
 * boots, all gems, and all three elemental bows so the fused
 * `item_elemental_bow` can form. The full 19-item catalog cheap-first so early
 * kills + the gold stipend produce visible buys quickly; the three artifact
 * bows come last as the fusion payoff. NOT used in real matches (difficulty
 * tiers never map here).
 *
 * A hero holds ~9 inventory slots, so no single bot can own all 19 — coverage
 * comes from the UNION across the roster. nextPurchase() rotates this order
 * per-bot (see `rotate`), so different bots march different slices and their
 * combined buys surface the whole catalog even under the slot cap.
 */
export const VALIDATION_BUILD_ORDER: readonly string[] = [
    "item_archer_ward", // 100  — consumable active
    "item_eagle_eye", // 150  — misc stat
    "item_dual_arrows", // 300  — proc
    "item_mana_siphon", // 300  — proc
    "item_burst_gem", // 300  — active (retreat cast)
    "item_swap_gem", // 300  — active
    "item_sacrificial_gem", // 300  — active
    "item_pull_gem", // 300  — active
    "item_vision_gem", // 300  — active
    "item_astral_compass", // 300  — proc
    "item_elven_boots", // 300  — boots component
    "item_marksmans_luck", // 600  — stacking crit
    "item_welling_boots", // 600  — boots
    "item_lifesteal_mask", // 700  — stat/heal
    "item_reinforced_bow", // 750  — stat
    "item_enchanted_boots", // 800  — boots (rare tier)
    "item_phoenix_shortbow", // 1000 — elemental component
    "item_jotnar_warbow", // 1000 — elemental component
    "item_raiju_longbow", // 1000 — elemental component → fuses to item_elemental_bow
];

export interface PlannedPurchase {
    itemName: string;
    cost: number;
}

/**
 * Rotation seed that makes a bot buy all 3 elemental bows FIRST (they are the
 * contiguous tail of VALIDATION_BUILD_ORDER), so it owns all three at once and
 * the fusion into item_elemental_bow fires on the recording. Handed to exactly
 * one designated bow-carrier bot; every other bot keeps its playerId seed so
 * the roster still spreads across the whole catalog. Derived from the order so
 * it can't drift if the build order is reordered.
 */
export const BOW_CARRIER_ROTATE = VALIDATION_BUILD_ORDER.indexOf("item_phoenix_shortbow");

/** Cyclic left-shift by `by` positions (non-negative, any magnitude). */
function rotateOrder(order: readonly string[], by: number): readonly string[] {
    const n = order.length;
    const shift = ((by % n) + n) % n;
    if (shift === 0) return order;
    const out: string[] = [];
    for (let i = 0; i < n; i++) out.push(order[(i + shift) % n]);
    return out;
}

/**
 * First unowned item in the tier's build order (bots save up; no skipping ahead).
 *
 * `rotate` (validation tier only) cyclically shifts the build order so different
 * bots buy different slices — the roster's combined buys cover the whole catalog
 * despite each hero's ~9-slot inventory cap. Ignored for real-match tiers, whose
 * fixed priority order must not depend on who is shopping.
 */
export function nextPurchase(
    owned: readonly string[],
    tier: ShoppingTier,
    rotate = 0,
): PlannedPurchase | undefined {
    if (tier === "none") return undefined;
    const baseOrder =
        tier === "basic"
            ? BASIC_BUILD_ORDER
            : tier === "fullActives"
              ? FULL_ACTIVES_BUILD_ORDER
              : tier === "validation"
                ? VALIDATION_BUILD_ORDER
                : FULL_BUILD_ORDER;
    const order =
        tier === "validation" && baseOrder.length > 0
            ? rotateOrder(baseOrder, rotate)
            : baseOrder;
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

/**
 * Distance (Dota units) the nearest enemy must be beyond for a bot to break
 * off and walk to the shop mid-life. Sits above the normal engage band (900)
 * and the sniper band (1400) so a bot never abandons a live duel to shop —
 * but a bot that is momentarily isolated commits instead of thrashing.
 *
 * Root cause it fixes (spec 001, Cause B): the old rule only entered shop when
 * `enemies.length === 0 || insideShopZone`; in a hot center FFA an enemy is
 * almost always visible, so a funded bot flip-flopped shop<->engage every tick
 * and never completed a purchase.
 */
export const SAFE_SHOP_BAND = 1500;

export interface ShopCommitInput {
    /** shouldShop(gold, next): can the bot afford its next planned item. */
    hasGold: boolean;
    insideShopZone: boolean;
    /** One-shot post-respawn beeline: commit regardless of enemies. */
    shopOnRespawn: boolean;
    /** Nearest visible enemy distance, or undefined when none is visible. */
    nearestEnemyDist: number | undefined;
}

/**
 * Whether a bot should commit to the SHOP state this tick. Pure — the FSM
 * (botAgent.nextState) still runs the retreat check first, so this only
 * decides shop-vs-engage/hunt for a bot that is not fleeing.
 */
export function shouldCommitToShop(i: ShopCommitInput): boolean {
    if (!i.hasGold) return false;
    if (i.shopOnRespawn) return true; // sticky beeline until the purchase lands
    if (i.insideShopZone) return true; // already there — buy
    if (i.nearestEnemyDist === undefined) return true; // no enemy — classic safe shop
    return i.nearestEnemyDist >= SAFE_SHOP_BAND; // enemy visible but far enough to risk the trip
}
