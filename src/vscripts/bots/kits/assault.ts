import { AbilityState, CastPlan, ClassAdvisor, KitContext, isCastable } from "./kitContext";

/** Spread Shot: 3-arrow frontal cone — worth it up close or into a cluster. */
const SPREAD_MAX_RANGE = 900;
const SPREAD_CLUSTER = 2;

/**
 * Both cone classes read the same rule and differ only in the ability they
 * fire — Assault casts `archer_spread_shot`, the tier-locked Volley class
 * (base hero hoodwink) casts `archer_spread_shot_volley`.
 */
function spreadAdvisor(abilityName: string): ClassAdvisor {
    return (ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined => {
        const t = ctx.target;
        if (!t || !isCastable(abilities, abilityName)) return undefined;
        if (t.distance <= SPREAD_MAX_RANGE || ctx.clusterCount >= SPREAD_CLUSTER) {
            return { abilityName, targetPos: t.pos };
        }
        return undefined;
    };
}

export const ASSAULT_ABILITIES: readonly string[] = ["archer_spread_shot"];
export const VOLLEY_ABILITIES: readonly string[] = ["archer_spread_shot_volley"];

export const adviseAssault: ClassAdvisor = spreadAdvisor("archer_spread_shot");
/** Tier-locked Volley class (npc_dota_hero_hoodwink): same cone rule, wider ability. */
export const adviseVolley: ClassAdvisor = spreadAdvisor("archer_spread_shot_volley");
