import { HitCounterTracker } from "./arrowHitCounters";
import { arrowSpeedBuff } from "./arrowSpeedBuff";
import { ALL_ELEMENTS, ELEMENTAL_BOW_ITEM, rollElementalProcs, type Element } from "./elementalBow";

/**
 * Showcase-only (spec 002 US3): force every on-hit bow proc so the burning /
 * frost / lightning arrow lands on the FIRST fired arrow, making the effect
 * watchable on camera instead of waiting on an 18%/15% roll. Gated on tools
 * mode + the `archer_wars_e2e_showcase` convar — the quality gate never sets
 * it, so its probabilistic `RandomFloat` proc paths (and pass=94) are unchanged.
 */
function forceShowcaseProc(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0;
}

/**
 * Centralized "an arrow just hit a hero" resolution — every weapons_armor-tab
 * passive item (dossier §Items) that says "on arrow hits"/"every Nth arrow"
 * is interpreted here, rather than duplicated per arrow-firing ability. Every
 * damaging arrow ability (`archer_arrow`, `archer_spread_shot`,
 * `archer_sniper_shot`, `archer_explosive_arrow`) calls `resolveArrowHit`
 * instead of calling `ApplyDamage` directly.
 *
 * Deliberately NOT used by `archer_holy_arrow` (the ult/"flaming boulder" nuke)
 * or `archer_hook`/`archer_grapple_volley` (grapples, not damaging arrows) —
 * ults and non-arrow abilities bypassing on-hit item procs is a common Dota
 * design pattern and is a DESIGN-FRESH call here (dossier doesn't specify
 * either way).
 *
 * These items are behaviourless `item_lua` entries (trivial `BaseItem`
 * classes in `items/item_*.ts`, see PLAN2-BUILD-TODO.md §4) — their entire
 * behavior is expressed here by reading their KV `AbilityValues` off the found
 * item instance via `GetSpecialValueFor`.
 */

const dualArrowCounter = new HitCounterTracker();
const astralCompassCounter = new HitCounterTracker();

/**
 * Test-only (publish quality gate): prime an every-Nth item's shared hit
 * counter so the caster's NEXT arrow hit triggers its payoff (Dual Arrows'
 * follow-up / Astral Compass' star). The gate fires one controlled arrow and
 * verifies the combined-damage / mana-restore signature; without priming, the
 * counter is a module singleton the OTHER sweep steps' arrows also advance
 * (the item lingers in inventory across its retries), so the payoff lands on
 * an unrelated arrow and the item's own verify sees only base damage. No-op
 * for any other item. Not used in normal play.
 */
export function primeCounterForTest(itemName: string, entindex: number, hitsNeeded: number): void {
    const counter =
        itemName === "item_dual_arrows"
            ? dualArrowCounter
            : itemName === "item_astral_compass"
              ? astralCompassCounter
              : undefined;
    if (!counter || hitsNeeded < 1) return;
    counter.reset(entindex);
    for (let i = 0; i < hitsNeeded - 1; i++) counter.recordHit(entindex, hitsNeeded);
}

/**
 * Applies one element's on-hit effect, reading the tuning values off
 * `sourceItem`'s KV — works for both the individual bows and the fused
 * Elemental Bow because the fused item's KV mirrors every component value
 * (burn_*, slow_*, armor_reduction, debuff_duration, arrow_speed_mult).
 */
function applyElementalEffect(
    element: Element,
    sourceItem: CDOTA_Item,
    caster: CDOTA_BaseNPC,
    target: CDOTA_BaseNPC,
    ability: CDOTA_Ability_Lua,
): void {
    if (element === "fire") {
        target.AddNewModifier(caster, ability, "modifier_burning_arrow", {
            duration: sourceItem.GetSpecialValueFor("burn_duration"),
            damagePerTick: sourceItem.GetSpecialValueFor("burn_damage_per_tick"),
        });
    } else if (element === "frost") {
        target.AddNewModifier(caster, ability, "modifier_frost_arrow", {
            slowPct: sourceItem.GetSpecialValueFor("slow_pct"),
            duration: sourceItem.GetSpecialValueFor("slow_duration"),
        });
        // Frost bite: on-hit cold damage + a visible ice burst on the target.
        const frostDamage = sourceItem.GetSpecialValueFor("frost_damage");
        if (frostDamage > 0) {
            ApplyDamage({
                victim: target,
                attacker: caster,
                damage: frostDamage,
                damage_type: DamageTypes.MAGICAL,
                ability,
            });
        }
        const burst = ParticleManager.CreateParticle(
            "particles/units/heroes/hero_crystalmaiden/maiden_crystal_nova_explosion.vpcf",
            ParticleAttachment.ABSORIGIN,
            target,
        );
        ParticleManager.SetParticleControl(burst, 0, target.GetAbsOrigin());
        ParticleManager.ReleaseParticleIndex(burst);
    } else {
        target.AddNewModifier(caster, ability, "modifier_lightning_arrow", {
            armorReduction: sourceItem.GetSpecialValueFor("armor_reduction"),
            duration: sourceItem.GetSpecialValueFor("debuff_duration"),
        });
        arrowSpeedBuff.grant(caster.entindex(), sourceItem.GetSpecialValueFor("arrow_speed_mult"));
    }
}

export interface ArrowHitParams {
    ability: CDOTA_Ability_Lua;
    caster: CDOTA_BaseNPC;
    target: CDOTA_BaseNPC;
    baseDamage: number;
    /** Set true for the "extra" arrow fired by Dual Arrows, to avoid infinite recursion. */
    isFollowUpArrow?: boolean;
}

export function resolveArrowHit(params: ArrowHitParams): void {
    if (!IsServer()) return;
    const { ability, caster, target, baseDamage } = params;

    let damage = baseDamage;

    // Reinforced Bow — flat arrow damage bonus (component tier).
    const reinforcedBow = caster.FindItemInInventory("item_reinforced_bow");
    if (reinforcedBow) {
        damage += reinforcedBow.GetSpecialValueFor("bonus_damage");
    }

    // Marksman's Luck — stacking crit chance + crit damage, highest owned tier wins.
    const luckTier =
        caster.FindItemInInventory("item_marksmans_luck_3") ??
        caster.FindItemInInventory("item_marksmans_luck_2") ??
        caster.FindItemInInventory("item_marksmans_luck");
    if (luckTier) {
        const chance = luckTier.GetSpecialValueFor("crit_chance");
        if (RandomFloat(0, 100) < chance) {
            damage *= luckTier.GetSpecialValueFor("crit_multiplier");
        }
    }

    ApplyDamage({
        victim: target,
        attacker: caster,
        damage,
        damage_type: DamageTypes.PURE,
        ability,
    });

    // Lifesteal Mask — 10% lifesteal on arrow hits.
    const lifestealMask = caster.FindItemInInventory("item_lifesteal_mask");
    if (lifestealMask) {
        const healAmount = damage * (lifestealMask.GetSpecialValueFor("lifesteal_pct") / 100);
        caster.Heal(healAmount, ability);
    }

    // Mana Siphon — chance to steal mana + regen.
    const manaSiphon = caster.FindItemInInventory("item_mana_siphon");
    if (manaSiphon) {
        const chance = manaSiphon.GetSpecialValueFor("steal_chance");
        if (RandomFloat(0, 100) < chance) {
            const stolen = manaSiphon.GetSpecialValueFor("mana_stolen");
            target.SpendMana(stolen, ability);
            caster.GiveMana(stolen);
        }
    }

    // Elemental Bow — the fused artifact (all 3 bows merged, see
    // lib/elementalBow.ts): one proc roll per hit; on proc, one random element
    // fires — or, on the all-roll, ALL THREE at once. Effect values come off
    // the fused item's own KV (mirrors of the component bows' values).
    const elementalBow = caster.FindItemInInventory(ELEMENTAL_BOW_ITEM);
    if (elementalBow) {
        // Showcase forces the all-proc so the fused arrow visibly fires every
        // element at once ("Elemental Arrow"); normal play rolls per hit.
        const elements = forceShowcaseProc()
            ? [...ALL_ELEMENTS]
            : rollElementalProcs(
                  { procRoll: RandomFloat(0, 100), allRoll: RandomFloat(0, 100), pickRoll: RandomFloat(0, 1) },
                  elementalBow.GetSpecialValueFor("proc_chance"),
                  elementalBow.GetSpecialValueFor("all_proc_chance"),
              );
        for (const element of elements) {
            applyElementalEffect(element, elementalBow, caster, target, ability);
        }
    }

    // Phoenix Shortbow — fire arrows: chance to apply burn DoT.
    const phoenixBow = caster.FindItemInInventory("item_phoenix_shortbow");
    if (phoenixBow && (forceShowcaseProc() || RandomFloat(0, 100) < phoenixBow.GetSpecialValueFor("proc_chance"))) {
        applyElementalEffect("fire", phoenixBow, caster, target, ability);
    }

    // Jötnar's Warbow — frost arrows: chance to slow.
    const frostBow = caster.FindItemInInventory("item_jotnar_warbow");
    if (frostBow && (forceShowcaseProc() || RandomFloat(0, 100) < frostBow.GetSpecialValueFor("proc_chance"))) {
        applyElementalEffect("frost", frostBow, caster, target, ability);
    }

    // Raiju's Longbow — lightning arrows: chance to reduce enemy armor AND speed
    // up the caster's next fired arrow (dossier: "chance to speed arrow + reduce
    // enemy armor"). The armor shred is an on-target debuff modifier; the speed
    // half is a per-caster one-shot buff consumed by the next arrow ability's
    // OnSpellStart (see lib/arrowSpeedBuff.ts) — it can't be a target modifier
    // because it affects a future projectile the caster hasn't fired yet.
    const lightningBow = caster.FindItemInInventory("item_raiju_longbow");
    if (lightningBow && (forceShowcaseProc() || RandomFloat(0, 100) < lightningBow.GetSpecialValueFor("proc_chance"))) {
        applyElementalEffect("lightning", lightningBow, caster, target, ability);
    }

    // Astral Compass — every 3rd hit, calls down a star for extra damage + mana regen.
    const astralCompass = caster.FindItemInInventory("item_astral_compass");
    if (astralCompass && !params.isFollowUpArrow) {
        const every = astralCompass.GetSpecialValueFor("hits_needed");
        if (astralCompassCounter.recordHit(caster.entindex(), every)) {
            ApplyDamage({
                victim: target,
                attacker: caster,
                damage: astralCompass.GetSpecialValueFor("star_damage"),
                damage_type: DamageTypes.MAGICAL,
                ability,
            });
            caster.GiveMana(astralCompass.GetSpecialValueFor("mana_restored"));
        }
    }

    // Dual Arrows — every 4th arrow fires an extra, reduced-damage follow-up arrow.
    const dualArrows = caster.FindItemInInventory("item_dual_arrows");
    if (dualArrows && !params.isFollowUpArrow) {
        const every = dualArrows.GetSpecialValueFor("hits_needed");
        if (dualArrowCounter.recordHit(caster.entindex(), every)) {
            resolveArrowHit({
                ability,
                caster,
                target,
                baseDamage: baseDamage * (dualArrows.GetSpecialValueFor("followup_damage_pct") / 100),
                isFollowUpArrow: true,
            });
        }
    }
}
