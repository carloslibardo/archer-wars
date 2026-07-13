import { ELEMENTAL_BOW_ITEM, type Element } from "./elementalBow";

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
 * map). Fallbacks if a primary renders wrong as a linear projectile on the VM
 * (frame review arbitrates, spec 003 discipline):
 *   fire      → particles/units/heroes/hero_clinkz/clinkz_searing_arrow.vpcf
 *   frost     → particles/units/heroes/hero_winter_wyvern/wyvern_arctic_burn_attack.vpcf
 *   lightning → particles/units/heroes/hero_razor/razor_base_attack.vpcf
 *   fused     → particles/units/heroes/hero_obsidian_destroyer/obsidian_destroyer_base_attack.vpcf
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
    frost: "particles/units/heroes/hero_drow/drow_frost_arrow.vpcf",
    lightning: "particles/units/heroes/hero_zuus/zuus_base_attack.vpcf",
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
    let best: BowVisual | undefined;
    for (const visual of BOW_VISUALS) {
        if (!itemNames.includes(visual.itemName)) continue;
        if (!best || visual.priority < best.priority) best = visual;
    }
    return best?.projectile;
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
