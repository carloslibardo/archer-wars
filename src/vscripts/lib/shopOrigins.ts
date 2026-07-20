/**
 * Single source of truth for "where are the shops?".
 *
 * `systems/shopZone.ts` (server-side zone tracking) and `bots/perception.ts`
 * (bot pathing target) both need the same answer, and each used to implement
 * the same two-step resolution independently: walk every entity named
 * `archer_wars_shop_zone`, and fall back to the arena manifest's `shopPoints()`
 * when the Hammer triggers aren't placed yet. Two copies meant a change to the
 * entity name or the fallback had to land twice, and a bot could path to a shop
 * the zone system wasn't tracking.
 *
 * Split by testability: `manifestShopOrigins` / `chooseShopOrigins` are pure
 * (vitest-covered), `entityShopOrigins` / `resolveShopOrigins` touch
 * `Entities.FindByName` and are only reachable in-game. Callers convert the
 * plain `{x, y}` pairs to whatever vector type they use.
 */
import { shopPoints } from "./arenaManifest";

/** Hammer entity name every placed shop trigger carries. */
export const SHOP_ZONE_ENTITY_NAME = "archer_wars_shop_zone";

/**
 * Nominal z for manifest-derived fallback origins — the whole interior is flat
 * field (Phase 3 flatten) at z=128, and `GetGroundPosition` snaps every origin
 * to the real surface before use anyway, so this is only a placeholder.
 */
export const FALLBACK_ORIGIN_Z = 128;

/** Flat 2D origin — the common shape both callers convert from. */
export interface ShopOrigin {
    x: number;
    y: number;
}

/** Where a resolved set of origins came from — callers warn once on fallback. */
export interface ResolvedShopOrigins {
    origins: ShopOrigin[];
    /** True when real `archer_wars_shop_zone` entities were found. */
    fromEntities: boolean;
}

/** PURE. The arena manifest's shop points as flat origins (the fallback set). */
export function manifestShopOrigins(): ShopOrigin[] {
    return shopPoints().map(p => ({ x: p[0], y: p[1] }));
}

/**
 * PURE. Placed entities win; an empty entity walk falls back to the manifest so
 * the shops are functional (and diagnosable) pre-Hammer rather than silently
 * absent. The `fromEntities` flag is what callers key their warn-once and their
 * caching on.
 */
export function chooseShopOrigins(
    fromEntities: readonly ShopOrigin[],
    fallback: readonly ShopOrigin[],
): ResolvedShopOrigins {
    if (fromEntities.length > 0) return { origins: [...fromEntities], fromEntities: true };
    return { origins: [...fallback], fromEntities: false };
}

/**
 * ENGINE. Every placed `archer_wars_shop_zone` entity's origin. Hammer can drop
 * more than one, and `Entities.FindByName` chains from the previous handle to
 * iterate them.
 */
export function entityShopOrigins(entityName: string = SHOP_ZONE_ENTITY_NAME): ShopOrigin[] {
    const origins: ShopOrigin[] = [];
    let handle = Entities.FindByName(undefined, entityName);
    while (handle) {
        const o = handle.GetAbsOrigin();
        origins.push({ x: o.x, y: o.y });
        handle = Entities.FindByName(handle, entityName);
    }
    return origins;
}

/** ENGINE. The full resolution both callers share: entities, else manifest. */
export function resolveShopOrigins(entityName: string = SHOP_ZONE_ENTITY_NAME): ResolvedShopOrigins {
    return chooseShopOrigins(entityShopOrigins(entityName), manifestShopOrigins());
}
