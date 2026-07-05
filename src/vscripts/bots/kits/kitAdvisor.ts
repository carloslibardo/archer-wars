import { adviseAssault } from "./assault";
import { adviseDemolitionist } from "./demolitionist";
import { adviseShadow } from "./shadow";
import { adviseSniper } from "./sniper";
import { AbilityState, CastPlan, ClassAdvisor, KitContext, isCastable } from "./kitContext";

/**
 * Per-class ability decisions for the ENGAGE state (design spec §Kit
 * advisors). Pure: context and ability castability arrive as plain data;
 * the returned CastPlan is executed by botAgent. Kit usage is gated by the
 * difficulty tier (kitTier 0 = basic arrow only, so no plan at all).
 *
 * The shared data surface (types + isCastable) lives in the leaf module
 * ./kitContext to avoid a kitAdvisor <-> kit require cycle; re-exported here
 * so existing importers (botAgent, kit tests) keep importing from kitAdvisor.
 */
export type { AbilityState, CastPlan, ClassAdvisor, KitContext, KitTarget } from "./kitContext";
export { isCastable } from "./kitContext";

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
