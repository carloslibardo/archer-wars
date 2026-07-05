import { AbilityState, CastPlan, KitContext, isCastable } from "./kitAdvisor";

/** Spread Shot: 3-arrow frontal cone — worth it up close or into a cluster. */
const SPREAD_MAX_RANGE = 900;
const SPREAD_CLUSTER = 2;

export function adviseAssault(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t || !isCastable(abilities, "archer_spread_shot")) return undefined;
    if (t.distance <= SPREAD_MAX_RANGE || ctx.clusterCount >= SPREAD_CLUSTER) {
        return { abilityName: "archer_spread_shot", targetPos: t.pos };
    }
    return undefined;
}
