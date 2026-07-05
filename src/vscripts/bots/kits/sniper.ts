import { AbilityState, CastPlan, KitContext, isCastable } from "./kitAdvisor";

/** Sniper Shot: high damage, long range — best on stationary or distant targets. */
const SNIPE_MIN_RANGE = 1400;

export function adviseSniper(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t || !isCastable(abilities, "archer_sniper_shot")) return undefined;
    if (t.stationary || t.distance >= SNIPE_MIN_RANGE) {
        return { abilityName: "archer_sniper_shot", targetPos: t.pos };
    }
    return undefined;
}
