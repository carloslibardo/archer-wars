import { AbilityState, CastPlan, KitContext, isCastable } from "./kitContext";

/** Grapple hook: pull a target out of position — only useful in the mid band. */
const HOOK_MIN_RANGE = 600;
const HOOK_MAX_RANGE = 1100;

export const SHADOW_ABILITIES: readonly string[] = ["archer_hook"];

export function adviseShadow(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t || !isCastable(abilities, "archer_hook")) return undefined;
    if (t.distance >= HOOK_MIN_RANGE && t.distance <= HOOK_MAX_RANGE) {
        return { abilityName: "archer_hook", targetPos: t.pos };
    }
    return undefined;
}
