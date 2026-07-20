/**
 * Star-POV combat edge (spec 2026-07-14 v2, `archer_wars_e2e_star`) — a hidden,
 * video-natural dominance bias for the recorded "star" player. Pure math so
 * vitest covers it on the Mac; the engine-side gating (tools mode + convar +
 * resolving who the star is) lives in arrowHitPipeline.ts.
 *
 * DESIGN-FRESH: the v1 showcase proved difficulty tier alone doesn't guarantee
 * the star wins (a hard bot won 20-4 over the unfair star), so the star hits
 * 50% harder and takes 30% less arrow damage (raised from 1.25/0.85 after the
 * 20260714T175546Z run: a hard rival still out-paced the star 20-11). Ults bypass the arrow pipeline
 * (existing rule) and stay unbuffed.
 */
export const STAR_DAMAGE_MULT = 1.5;
export const STAR_SHIELD_MULT = 0.7;

/**
 * Adjust one arrow hit's damage for the star bias. The pipeline never resolves
 * self-hits, so attackerIsStar and targetIsStar are never both true.
 */
export function starAdjustedDamage(damage: number, attackerIsStar: boolean, targetIsStar: boolean): number {
    if (attackerIsStar) return damage * STAR_DAMAGE_MULT;
    if (targetIsStar) return damage * STAR_SHIELD_MULT;
    return damage;
}
