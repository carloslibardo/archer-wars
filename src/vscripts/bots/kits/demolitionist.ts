import { AbilityState, CastPlan, KitContext, isCastable } from "./kitContext";

/**
 * Seed Explosive Arrows during the orbit, then Detonate once the target is
 * standing in a seeded cluster. The seed→detonate combo is gated to
 * kitTier >= 2 (design spec: "Combo gated to Hard+").
 */
const DETONATE_MIN_CHARGES = 2;

/**
 * Shared by Demolitionist (base clinkz) and the tier-locked Medusa class,
 * whose signature slots carry the exact same two abilities (only the ult
 * differs, and ults are decided in kitAdvisor).
 */
export const DEMOLITIONIST_ABILITIES: readonly string[] = ["archer_explosive_arrow", "archer_detonate"];

export function adviseDemolitionist(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t) return undefined;
    if (ctx.kitTier >= 2 && ctx.plantedCharges >= DETONATE_MIN_CHARGES && isCastable(abilities, "archer_detonate")) {
        return { abilityName: "archer_detonate" };
    }
    if (isCastable(abilities, "archer_explosive_arrow")) {
        return { abilityName: "archer_explosive_arrow", targetPos: t.pos };
    }
    return undefined;
}
