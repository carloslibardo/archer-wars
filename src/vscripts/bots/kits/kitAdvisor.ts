import { Vec2 } from "../vec";
import { adviseAssault } from "./assault";
import { adviseDemolitionist } from "./demolitionist";
import { adviseShadow } from "./shadow";
import { adviseSniper } from "./sniper";

/**
 * Per-class ability decisions for the ENGAGE state (design spec §Kit
 * advisors). Pure: context and ability castability arrive as plain data;
 * the returned CastPlan is executed by botAgent. Kit usage is gated by the
 * difficulty tier (kitTier 0 = basic arrow only, so no plan at all).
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

const HOLY_ARROW_FINISH_HP = 0.35;
const HOLY_ARROW_MAX_RANGE = 1800;

// Keyed by the BASE hero name: each archer class overrides a base hero in
// place (OAA pattern, see systems/heroPick.ts), so GetUnitName() returns the
// base name — the old `_custom` override names never register as spawnable.
const KIT_BY_HERO: Record<string, ClassAdvisor> = {
    npc_dota_hero_windrunner: adviseAssault, // Assault
    npc_dota_hero_mirana: adviseSniper, // Sniper
    npc_dota_hero_drow_ranger: adviseShadow, // Shadow
    npc_dota_hero_clinkz: adviseDemolitionist, // Demolitionist
};

export function adviseKit(heroUnitName: string, ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    if (ctx.kitTier < 1) return undefined;

    // Shared ult first: finish a low-HP target with Holy Arrow. Shadow never
    // has the ability, so its castable flag is simply always false.
    const t = ctx.target;
    if (
        t !== undefined &&
        t.hpPct <= HOLY_ARROW_FINISH_HP &&
        t.distance <= HOLY_ARROW_MAX_RANGE &&
        isCastable(abilities, "archer_holy_arrow")
    ) {
        return { abilityName: "archer_holy_arrow", targetPos: t.pos };
    }

    const advisor = KIT_BY_HERO[heroUnitName];
    return advisor !== undefined ? advisor(ctx, abilities) : undefined;
}
