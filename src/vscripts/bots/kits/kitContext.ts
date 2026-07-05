import { Vec2 } from "../vec";

/**
 * Shared kit-advisor data surface — a LEAF module. The per-class kits
 * (assault/demolitionist/shadow/sniper) and the kitAdvisor dispatcher both
 * import from here; nothing here imports them back. This breaks the require
 * cycle that otherwise formed (kitAdvisor -> kit -> kitAdvisor), which the
 * Lua runtime rejected with "loop or previous error loading module" and
 * aborted the whole vscript before the bot harness could engage.
 */
export interface KitTarget {
    pos: Vec2;
    hpPct: number;
    distance: number;
    stationary: boolean;
}

export interface KitContext {
    selfHpPct: number;
    target?: KitTarget;
    /** Visible enemies within 350 units of the target (spread-shot value). */
    clusterCount: number;
    /** Own explosive charges planted near the target (Demolitionist combo). */
    plantedCharges: number;
    kitTier: 0 | 1 | 2 | 3;
}

export interface AbilityState {
    name: string;
    castable: boolean;
}

export interface CastPlan {
    abilityName: string;
    /** Point cast when set; no-target cast when omitted. */
    targetPos?: Vec2;
}

export type ClassAdvisor = (ctx: KitContext, abilities: AbilityState[]) => CastPlan | undefined;

export function isCastable(abilities: AbilityState[], name: string): boolean {
    return abilities.some(a => a.name === name && a.castable);
}
