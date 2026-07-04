import { HitCounterTracker } from "./arrowHitCounters";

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
 * Most of these items are pure `item_datadriven` KV entries with no TS file
 * of their own (see `npc_items_custom.txt` + the itemCatalog note on this
 * architecture) — their entire behavior is expressed here by reading their
 * KV `AbilityValues` off the found item instance via `GetSpecialValueFor`.
 */

const dualArrowCounter = new HitCounterTracker();
const astralCompassCounter = new HitCounterTracker();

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

    // Phoenix Shortbow — fire arrows: chance to apply burn DoT.
    const phoenixBow = caster.FindItemInInventory("item_phoenix_shortbow");
    if (phoenixBow) {
        const chance = phoenixBow.GetSpecialValueFor("proc_chance");
        if (RandomFloat(0, 100) < chance) {
            target.AddNewModifier(caster, ability, "modifier_burning_arrow", {
                duration: phoenixBow.GetSpecialValueFor("burn_duration"),
                damagePerTick: phoenixBow.GetSpecialValueFor("burn_damage_per_tick"),
            });
        }
    }

    // Jötnar's Warbow — frost arrows: chance to slow.
    const frostBow = caster.FindItemInInventory("item_jotnar_warbow");
    if (frostBow) {
        const chance = frostBow.GetSpecialValueFor("proc_chance");
        if (RandomFloat(0, 100) < chance) {
            target.AddNewModifier(caster, ability, "modifier_frost_arrow", {
                slowPct: frostBow.GetSpecialValueFor("slow_pct"),
                duration: frostBow.GetSpecialValueFor("slow_duration"),
            });
        }
    }

    // Raiju's Longbow — lightning arrows: chance to reduce enemy armor.
    // NOTE (DESIGN-FRESH simplification): the dossier's "+ speed arrow" half of
    // this proc (bonus projectile speed on the caster's *next* arrow) is not
    // implemented in v1 — it would need per-caster "next cast" state threaded
    // through every arrow-firing ability's OnSpellStart. Tracked in
    // PLAN2-BUILD-TODO.md rather than half-implemented here.
    const lightningBow = caster.FindItemInInventory("item_raiju_longbow");
    if (lightningBow) {
        const chance = lightningBow.GetSpecialValueFor("proc_chance");
        if (RandomFloat(0, 100) < chance) {
            target.AddNewModifier(caster, ability, "modifier_lightning_arrow", {
                armorReduction: lightningBow.GetSpecialValueFor("armor_reduction"),
                duration: lightningBow.GetSpecialValueFor("debuff_duration"),
            });
        }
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
