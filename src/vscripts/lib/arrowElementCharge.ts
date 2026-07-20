import type { Element } from "./elementalBow";

/**
 * Per-cast record of the elements an arrow should apply on hit.
 *
 * R11 moved the elemental proc from hit-time to a single cast-time roll
 * (lib/elementalVisuals.ts#rollArrowVisual). The arrow ability's OnSpellStart
 * rolls once and stashes the result here; the hit pipeline
 * (lib/arrowHitPipeline.ts) reads it back, so the arrow's look and its effect
 * can never disagree. Kept pure (plain number keys) so it is unit-testable.
 *
 * TWO KEYINGS, deliberately:
 *
 *  - **by PROJECTILE id** (`setForProjectile`/`resolve`) — the accurate one.
 *    `ProjectileManager.CreateLinearProjectile` returns an id per projectile;
 *    the ability stores the roll under it and the hit site recovers it from
 *    `OnProjectileHitHandle`'s handle argument. Overlapping casts (a Dual
 *    Arrows follow-up, or a re-cast while the first arrow is still in flight)
 *    can no longer make an in-flight arrow adopt the newer roll.
 *
 *  - **by ABILITY entindex** (`set`/`get`) — the pre-existing fallback, kept
 *    because the engine only calls ONE of `OnProjectileHitHandle` /
 *    `OnProjectileHit`, and only the former carries the handle. If a build ever
 *    lands on the handle-less callback, `resolve` degrades to the old
 *    ability-keyed behavior (last cast wins) instead of silently dropping every
 *    elemental proc. Residual limitation on that path only: an arrow still in
 *    flight when the same ability is cast again applies the newer roll.
 *
 * Reads are non-consuming: one cast can fire several projectiles (Spread Shot's
 * cone) and each shares the cast's roll. Projectile entries are dropped by the
 * ability at hit/expiry time via `clearProjectile` — every linear projectile
 * ends in exactly one hit callback, so the map does not grow unbounded.
 */
export class ArrowElementChargeStore {
    private byAbility = new Map<number, Element[]>();
    private byProjectile = new Map<number, Element[]>();

    set(abilityId: number, elements: Element[]): void {
        this.byAbility.set(abilityId, elements);
    }

    get(abilityId: number): Element[] {
        return this.byAbility.get(abilityId) ?? [];
    }

    clear(abilityId: number): void {
        this.byAbility.delete(abilityId);
    }

    /** Stash this cast's roll under one of the projectiles it launched. */
    setForProjectile(projectileId: number, elements: Element[]): void {
        this.byProjectile.set(projectileId, elements);
    }

    clearProjectile(projectileId: number): void {
        this.byProjectile.delete(projectileId);
    }

    /**
     * Elements this specific arrow must apply. Prefers the per-projectile entry
     * and only falls back to the ability-keyed one when the hit site could not
     * supply a projectile id (see the class doc).
     */
    resolve(abilityId: number, projectileId?: number): Element[] {
        if (projectileId !== undefined) {
            const perProjectile = this.byProjectile.get(projectileId);
            if (perProjectile !== undefined) return perProjectile;
        }
        return this.get(abilityId);
    }
}

/** Process-wide singleton shared by the arrow abilities and the hit pipeline. */
export const arrowElementCharge = new ArrowElementChargeStore();
