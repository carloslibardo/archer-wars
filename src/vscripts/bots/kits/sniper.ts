import { AbilityState, CastPlan, ClassAdvisor, KitContext, isCastable } from "./kitContext";

/**
 * Sniper Shot: high damage, long range — best on stationary or distant
 * targets. Also the band BotAgent orbits at for the sniper classes, so this
 * number has exactly one home (bots/kits/kitAdvisor re-exports it via
 * `preferredEngageBand`).
 */
export const SNIPE_MIN_RANGE = 1400;

/**
 * Both snipe classes read the same rule and differ only in the ability they
 * fire — Sniper casts `archer_sniper_shot`, the tier-locked Deadeye class
 * (base hero sniper) casts `archer_sniper_shot_deadeye`.
 */
function snipeAdvisor(abilityName: string): ClassAdvisor {
    return (ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined => {
        const t = ctx.target;
        if (!t || !isCastable(abilities, abilityName)) return undefined;
        if (t.stationary || t.distance >= SNIPE_MIN_RANGE) {
            return { abilityName, targetPos: t.pos };
        }
        // Full kit: no snipe window right now — send the hawk toward the
        // last-seen target instead of standing idle.
        if (ctx.kitTier >= 2 && isCastable(abilities, "archer_scout_bird")) {
            return { abilityName: "archer_scout_bird", targetPos: t.pos };
        }
        return undefined;
    };
}

export const SNIPER_ABILITIES: readonly string[] = ["archer_sniper_shot", "archer_scout_bird"];
export const DEADEYE_ABILITIES: readonly string[] = ["archer_sniper_shot_deadeye", "archer_scout_bird"];

export const adviseSniper: ClassAdvisor = snipeAdvisor("archer_sniper_shot");
/** Tier-locked Deadeye class (npc_dota_hero_sniper): same snipe rule, stronger shot. */
export const adviseDeadeye: ClassAdvisor = snipeAdvisor("archer_sniper_shot_deadeye");
