import { ALL_ELEMENTS, ELEMENTAL_BOW_ITEM, type Element } from "./elementalBow";
import { arrowElementCharge } from "./arrowElementCharge";

/**
 * Persistent elemental visual identity (spec 004) — pure mapping layer.
 *
 * Arrows in Archer Wars are ABILITY linear projectiles (archer_arrow etc.),
 * not basic attacks, so the "equipped bow changes your arrows" visual is a
 * per-shot function of the caster's inventory injected into each arrow
 * ability's `EffectName` — recomputed every cast, which makes drop-revert and
 * respawn-persistence automatic. No engine globals in the mapping half so
 * vitest covers catalog integrity and precedence directly.
 *
 * Particle choices (research.md R3, stock assets, high contrast on the green
 * map). R11: frost (drow_frost_arrow) and lightning (zuus_base_attack) read as
 * NOTHING at gameplay speed — only legible at 0.35x demo speed (spec 004 ledger
 * runs 4–5). Swapped to beefier particles below; PROVISIONAL until VM frame
 * review confirms them at full speed. Revert targets if a swap renders wrong as
 * a linear projectile (frame review arbitrates, spec 003 discipline):
 *   frost     → particles/units/heroes/hero_drow/drow_frost_arrow.vpcf
 *   lightning → particles/units/heroes/hero_zuus/zuus_base_attack.vpcf
 * The caster proc flash (rollArrowVisualFor) marks every proc regardless, so a
 * revert still leaves the proc visible.
 *
 * Fused-projectile particle history (frame-verified, spec 004 run ledger):
 * skywrath arcane_bolt (run 20260713T014504Z) and puck illusory_orb (runs
 * 020223Z + 021750Z, the latter WITH precache) all rendered NOTHING as a
 * linear-projectile EffectName while fire/frost/lightning rendered fine.
 * Rule adopted: only particles PROVEN to render in this game may ship —
 * mirana_spell_arrow is proven (archer_sniper_shot/explosive default) and is
 * visually distinct from the fire wave, blue frost orb and gold zeus bolt.
 */

export type VisualElement = Element | "fused";

export interface BowVisual {
    itemName: string;
    element: VisualElement;
    /** Linear-projectile particle every arrow uses while this bow is carried. */
    projectile: string;
    /** Lower wins when several bows are carried: fused > fire > frost > lightning. */
    priority: number;
}

export const PROJECTILE_BY_ELEMENT: Record<VisualElement, string> = {
    fire: "particles/units/heroes/hero_lina/lina_spell_dragon_slave.vpcf",
    frost: "particles/units/heroes/hero_winter_wyvern/wyvern_arctic_burn_attack.vpcf",
    lightning: "particles/units/heroes/hero_razor/razor_base_attack.vpcf",
    fused: "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
};

/** Precedence order mirrors ALL_ELEMENTS (fire, frost, lightning) with fused first. */
export const BOW_VISUALS: readonly BowVisual[] = [
    { itemName: ELEMENTAL_BOW_ITEM, element: "fused", projectile: PROJECTILE_BY_ELEMENT.fused, priority: 0 },
    { itemName: "item_phoenix_shortbow", element: "fire", projectile: PROJECTILE_BY_ELEMENT.fire, priority: 1 },
    { itemName: "item_jotnar_warbow", element: "frost", projectile: PROJECTILE_BY_ELEMENT.frost, priority: 2 },
    { itemName: "item_raiju_longbow", element: "lightning", projectile: PROJECTILE_BY_ELEMENT.lightning, priority: 3 },
];

/**
 * Victim body FX per element, consumed by the proc modifiers'
 * GetEffectName/GetEffectAttachType (spec 004 US2). Deliberately NO "fused"
 * entry: the fused bow applies the rolled element's modifier, so the victim
 * always shows a real element (US3) — a combined status FX would be a lie.
 * Frost's pair is already declared on modifier_frost_arrow (shipped 2026-07-08);
 * listed here so the catalog is the single reference for frame review.
 */
export const VICTIM_FX: Record<Element, { effect: string }> = {
    fire: { effect: "particles/units/heroes/hero_huskar/huskar_burning_spear_debuff.vpcf" },
    frost: { effect: "particles/generic_gameplay/generic_slowed_cold.vpcf" },
    lightning: { effect: "particles/units/heroes/hero_disruptor/disruptor_thunder_strike_buff.vpcf" },
};

/**
 * The projectile the carrier's arrows should use, from a plain item-name list.
 * Returns undefined when no elemental bow is carried — callers fall back to
 * the ability's default particle.
 */
export function arrowProjectileForItems(itemNames: readonly string[]): string | undefined {
    return winningBowVisual(itemNames)?.projectile;
}

export interface ArrowVisualRoll {
    /** Projectile particle to skin this cast's arrows with. Undefined = ability default. */
    skin?: string;
    /** Elements to apply on hit; empty when the cast did not proc. */
    elements: Element[];
}

/** The highest-precedence elemental bow carried (fused > fire > frost > lightning), or undefined. */
export function winningBowVisual(itemNames: readonly string[]): BowVisual | undefined {
    let best: BowVisual | undefined;
    for (const visual of BOW_VISUALS) {
        if (!itemNames.includes(visual.itemName)) continue;
        if (!best || visual.priority < best.priority) best = visual;
    }
    return best;
}

/**
 * R11: a single cast-time roll decides whether this shot is an elemental arrow.
 * On proc (procRoll < procChance) the arrow is skinned AND its hit is guaranteed
 * to apply the element(s): a single bow applies its one element, the fused bow
 * applies all three in parallel. On a miss the arrow is plain and applies nothing
 * — so ~1 in 5 (single) / ~3 in 10 (fused) arrows visibly mean a proc.
 */
export function rollArrowVisual(
    visual: BowVisual | undefined,
    procRoll: number,
    procChance: number,
): ArrowVisualRoll {
    if (!visual || procRoll >= procChance) return { elements: [] };
    const elements: Element[] = visual.element === "fused" ? [...ALL_ELEMENTS] : [visual.element];
    return { skin: visual.projectile, elements };
}

/**
 * Engine-side wrapper: reads the caster's live inventory with the SAME
 * FindItemInInventory keys the proc path uses (lib/arrowHitPipeline.ts), so
 * the arrow's look and its on-hit behavior can never disagree.
 */
export function arrowProjectileFor(caster: CDOTA_BaseNPC): string | undefined {
    const carried: string[] = [];
    for (const visual of BOW_VISUALS) {
        if (caster.FindItemInInventory(visual.itemName)) carried.push(visual.itemName);
    }
    return arrowProjectileForItems(carried);
}

/**
 * Showcase-only (spec 002 US3): force the elemental proc so the demo arrow is
 * skinned and lands its effect on the FIRST fired arrow instead of waiting on a
 * ~20%/~30% roll. Gated on tools mode + the `archer_wars_e2e_showcase` convar
 * (the quality gate never sets it, so normal probabilistic play is unchanged).
 * Relocated here from lib/arrowHitPipeline.ts in R11 when the roll moved to cast
 * time.
 */
function forceShowcaseProc(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0;
}

/** ~1s caster flash so the proc moment reads even if the projectile skin is thin. */
const PROC_FLASH_DURATION = 1.0;

function spawnProcFlash(caster: CDOTA_BaseNPC, elements: Element[]): void {
    for (const element of elements) {
        const pfx = ParticleManager.CreateParticle(
            VICTIM_FX[element].effect,
            ParticleAttachment.ABSORIGIN_FOLLOW,
            caster,
        );
        ParticleManager.SetParticleControlEnt(
            pfx,
            0,
            caster,
            ParticleAttachment.ABSORIGIN_FOLLOW,
            "attach_hitloc",
            caster.GetAbsOrigin(),
            true,
        );
        Timers.CreateTimer(PROC_FLASH_DURATION, () => {
            ParticleManager.DestroyParticle(pfx, false);
            ParticleManager.ReleaseParticleIndex(pfx);
            return undefined;
        });
    }
}

/**
 * R11 cast-time entry point. Rolls once for this cast, stashes the elements the
 * hit pipeline must apply, flashes the caster on a proc, and returns the roll
 * (`skin` undefined = ability default particle).
 *
 * The ability-entindex stash written here is the FALLBACK keying only (see
 * lib/arrowElementCharge.ts): the caller is expected to re-stash the returned
 * `elements` under each projectile id `CreateLinearProjectile` hands back, so
 * overlapping casts cannot repaint an arrow that is already in flight.
 * Called from every arrow ability's OnSpellStart.
 */
export function rollArrowVisualFor(caster: CDOTA_BaseNPC, ability: CDOTA_Ability_Lua): ArrowVisualRoll {
    const carried: string[] = [];
    for (const visual of BOW_VISUALS) {
        if (caster.FindItemInInventory(visual.itemName)) carried.push(visual.itemName);
    }
    const visual = winningBowVisual(carried);
    if (!visual) {
        arrowElementCharge.clear(ability.entindex());
        return { elements: [] };
    }
    const item = caster.FindItemInInventory(visual.itemName);
    const procChance = item ? item.GetSpecialValueFor("proc_chance") : 0;
    // Force a proc in showcase by rolling below any positive chance.
    const procRoll = forceShowcaseProc() ? -1 : RandomFloat(0, 100);
    const result = rollArrowVisual(visual, procRoll, procChance);
    arrowElementCharge.set(ability.entindex(), result.elements);
    if (result.elements.length > 0) spawnProcFlash(caster, result.elements);
    return result;
}
