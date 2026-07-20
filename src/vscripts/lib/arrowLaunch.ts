import { terrainLaunchAdjust } from "./arenaManifest";
import { arrowSpeedBuff } from "./arrowSpeedBuff";
import { trackArrowLaunch } from "../bots/threatRegistrySingleton";

/**
 * Shared launch sequence for the four damaging arrow abilities (archer_arrow,
 * archer_sniper_shot, archer_explosive_arrow, archer_spread_shot).
 *
 * Each of them repeated the same ~25 lines: aim from the cursor, flatten and
 * normalize, scale the speed by the Raiju buff, clamp the flight with
 * `terrainLaunchAdjust`, create the linear projectile, then register it with the
 * bot threat registry. Drift had already crept in (spread_shot re-ran the
 * terrain adjust per cone arrow, the others once) — collapsing the sequence here
 * removes the room for it.
 *
 * Kept engine-thin on purpose: everything that can be pure lives in the small
 * exported helpers below (unit-tested in `__tests__/arrowLaunch.test.ts`); the
 * rest is straight-line engine calls in the SAME ORDER the abilities used.
 */

/** Every arrow spawns this far ahead of the caster (also assumed by trackArrowLaunch). */
export const ARROW_SPAWN_OFFSET = 60;

/**
 * Hit radius from KV with a hard-coded floor. A missing/misspelled
 * `AbilityValues` key reads back as 0, which would shrink the projectile hitbox
 * to nothing and silently make the ability un-landable — so a non-positive KV
 * read falls back to the literal the ability shipped with.
 */
export function resolveHitRadius(kvValue: number, fallback: number): number {
    return kvValue > 0 ? kvValue : fallback;
}

/** Flat (z=0) unit direction from the caster to this cast's cursor position. */
export function arrowAimDirection(caster: CDOTA_BaseNPC, ability: CDOTA_Ability_Lua): Vector {
    const diff = (ability.GetCursorPosition() - caster.GetAbsOrigin()) as Vector;
    diff.z = 0;
    return diff.Normalized();
}

/**
 * This cast's launch speed: the ability's `speed` special scaled by Raiju's
 * Longbow lightning proc, which is consumed once per cast (a multi-projectile
 * cast shares one consumption, matching the pre-refactor behavior).
 */
export function consumeArrowLaunchSpeed(caster: CDOTA_BaseNPC, ability: CDOTA_Ability_Lua): number {
    return ability.GetSpecialValueFor("speed") * arrowSpeedBuff.consume(caster.entindex());
}

export interface FireArrowOptions {
    /** Registry name for the bot threat registry (the ability's KV name). */
    abilityName: string;
    /** Cast origin — the caster's position at cast time. */
    origin: Vector;
    /** Flat unit direction for THIS projectile (cone arrows pass their own). */
    dir: Vector;
    /** Pre-terrain-adjust speed, usually from `consumeArrowLaunchSpeed`. */
    speed: number;
    /** Nominal flight range before ruin/cliff clamping. */
    range: number;
    radius: number;
    effectName: string;
    visionRadius: number;
}

/**
 * Terrain-clamps the flight, creates the linear projectile, tracks it for bot
 * perception and returns its projectile id (used to key the cast's elemental
 * charge per projectile — see lib/arrowElementCharge.ts).
 *
 * `terrainLaunchAdjust` runs per CALL, i.e. per projectile: for the cone
 * abilities each arrow flies a different heading, so each one must be clamped
 * against the ruins/cliffs on ITS OWN line. That was already spread_shot's
 * behavior and it is the correct one; the single-projectile abilities are
 * unaffected (one call = one adjust, as before).
 */
export function fireArrow(
    caster: CDOTA_BaseNPC,
    ability: CDOTA_Ability_Lua,
    opts: FireArrowOptions,
): ProjectileID {
    const { origin, dir } = opts;
    const adj = terrainLaunchAdjust({
        origin: [origin.x, origin.y],
        dir: [dir.x, dir.y],
        range: opts.range,
        speed: opts.speed,
    });
    const projectile = ProjectileManager.CreateLinearProjectile({
        Ability: ability,
        Source: caster,
        EffectName: opts.effectName,
        vSpawnOrigin: (origin + dir * ARROW_SPAWN_OFFSET) as Vector,
        fDistance: adj.distance,
        fStartRadius: opts.radius,
        fEndRadius: opts.radius,
        vVelocity: (dir * adj.speed) as Vector,
        iUnitTargetTeam: UnitTargetTeam.ENEMY,
        iUnitTargetType: UnitTargetType.HERO,
        bProvidesVision: true,
        iVisionRadius: opts.visionRadius,
    });
    trackArrowLaunch({
        ability,
        caster,
        abilityName: opts.abilityName,
        origin,
        dir,
        radius: opts.radius,
        speed: adj.speed,
        distance: adj.distance,
    });
    return projectile;
}
