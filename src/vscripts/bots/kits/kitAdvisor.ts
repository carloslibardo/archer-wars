import { ASSAULT_ABILITIES, VOLLEY_ABILITIES, adviseAssault, adviseVolley } from "./assault";
import { DEMOLITIONIST_ABILITIES, adviseDemolitionist } from "./demolitionist";
import { SHADOW_ABILITIES, adviseShadow } from "./shadow";
import { DEADEYE_ABILITIES, SNIPER_ABILITIES, SNIPE_MIN_RANGE, adviseDeadeye, adviseSniper } from "./sniper";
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
/** Grapple Volley (Shadow/Medusa ult) reaches 1200; leave margin for the target moving. */
const GRAPPLE_VOLLEY_MAX_RANGE = 1100;

/**
 * Ults every class shares dispatch on castability alone — a class without the
 * slot simply never reports it castable. Kept out of the per-class advisors so
 * classes that pair the SAME signature kit with DIFFERENT ults (Demolitionist
 * + Medusa) can reuse one advisor.
 */
const SHARED_ULT_ABILITIES: readonly string[] = ["archer_holy_arrow", "archer_grapple_volley"];

interface KitEntry {
    advise: ClassAdvisor;
    /** Every ability this kit's advisor can name — the source of KIT_ABILITY_NAMES. */
    abilities: readonly string[];
}

// Keyed by the BASE hero name: each archer class overrides a base hero in
// place (OAA pattern, see systems/heroPick.ts), so GetUnitName() returns the
// base name — the old `_custom` override names never register as spawnable.
// The tier-locked classes (hoodwink/medusa/sniper) are here too: without an
// entry a bot piloting one would never cast its signature ability at all.
const KIT_BY_HERO: Record<string, KitEntry> = {
    npc_dota_hero_windrunner: { advise: adviseAssault, abilities: ASSAULT_ABILITIES }, // Assault
    npc_dota_hero_mirana: { advise: adviseSniper, abilities: SNIPER_ABILITIES }, // Sniper
    npc_dota_hero_drow_ranger: { advise: adviseShadow, abilities: SHADOW_ABILITIES }, // Shadow
    npc_dota_hero_clinkz: { advise: adviseDemolitionist, abilities: DEMOLITIONIST_ABILITIES }, // Demolitionist
    npc_dota_hero_hoodwink: { advise: adviseVolley, abilities: VOLLEY_ABILITIES }, // tier-locked Volley
    // tier-locked Medusa: same explosive/detonate signature kit as Demolitionist.
    npc_dota_hero_medusa: { advise: adviseDemolitionist, abilities: DEMOLITIONIST_ABILITIES },
    npc_dota_hero_sniper: { advise: adviseDeadeye, abilities: DEADEYE_ABILITIES }, // tier-locked Deadeye
};

/**
 * Every ability name any advisor can name, derived from the kit table rather
 * than hand-listed — a new kit can no longer drift out of the castability
 * probe BotAgent feeds back in (the bug that left archer_grapple_volley,
 * archer_spread_shot_volley and archer_sniper_shot_deadeye permanently
 * "not castable" and therefore never cast).
 */
function dedupe(names: readonly string[]): string[] {
    const out: string[] = [];
    for (const n of names) if (!out.includes(n)) out.push(n);
    return out;
}

function collectAllKitAbilities(): string[] {
    const names: string[] = [...SHARED_ULT_ABILITIES];
    for (const hero of Object.keys(KIT_BY_HERO)) {
        for (const name of KIT_BY_HERO[hero].abilities) names.push(name);
    }
    return dedupe(names);
}

export const ALL_KIT_ABILITY_NAMES: readonly string[] = collectAllKitAbilities();

/**
 * The ability names worth probing for THIS hero: the shared ults plus its own
 * kit. Unknown hero (class swap in flight) → the full union, so nothing is
 * silently unavailable.
 */
export function kitAbilityNames(heroUnitName: string): readonly string[] {
    const entry = KIT_BY_HERO[heroUnitName];
    if (entry === undefined) return ALL_KIT_ABILITY_NAMES;
    return dedupe([...SHARED_ULT_ABILITIES, ...entry.abilities]);
}

/** Default strafe-orbit band; the snipe classes hold much further out. */
export const DEFAULT_ENGAGE_BAND = 900;

// Single home for the sniper band: it IS adviseSniper's minimum snipe range,
// so orbiting closer would guarantee the advisor never finds a snipe window.
const ENGAGE_BAND_BY_HERO: Record<string, number> = {
    npc_dota_hero_mirana: SNIPE_MIN_RANGE, // Sniper
    npc_dota_hero_sniper: SNIPE_MIN_RANGE, // tier-locked Deadeye
};

export function preferredEngageBand(heroUnitName: string): number {
    const band = ENGAGE_BAND_BY_HERO[heroUnitName];
    return band !== undefined ? band : DEFAULT_ENGAGE_BAND;
}

/** True for the classes that hold the snipe band (Take Aim: stand still in band). */
export function isSniperBandHero(heroUnitName: string): boolean {
    return ENGAGE_BAND_BY_HERO[heroUnitName] !== undefined;
}

export function adviseKit(heroUnitName: string, ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    if (ctx.kitTier < 1) return undefined;

    // Shared ults first: finish a low-HP target with Holy Arrow. Shadow never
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
    // Grapple Volley (Shadow + Medusa ult): a 3-hook cone, so it wants the
    // target in reach — and it is worth the ult only on the full kit.
    if (
        t !== undefined &&
        ctx.kitTier >= 2 &&
        t.distance <= GRAPPLE_VOLLEY_MAX_RANGE &&
        isCastable(abilities, "archer_grapple_volley")
    ) {
        return { abilityName: "archer_grapple_volley", targetPos: t.pos };
    }

    const entry = KIT_BY_HERO[heroUnitName];
    return entry !== undefined ? entry.advise(ctx, abilities) : undefined;
}
