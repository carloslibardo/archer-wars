import { HitCounterTracker } from "./arrowHitCounters";
import { arrowSpeedBuff } from "./arrowSpeedBuff";
import { ELEMENTAL_BOW_ITEM, type Element } from "./elementalBow";
import { arrowElementCharge } from "./arrowElementCharge";
import { starAdjustedDamage } from "./starBoost";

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
export function primeCounterForTest(itemName: string, casterEntIndex: number, hitsNeeded: number): void {
    const counter =
        itemName === "item_dual_arrows"
            ? dualArrowCounter
            : itemName === "item_astral_compass"
              ? astralCompassCounter
              : undefined;
    if (!counter || hitsNeeded < 1) return;
    // Counters are keyed by PLAYER id, not entity index (see resolveArrowHit) —
    // callers hand us the caster entindex, so resolve it the same way.
    const caster = EntIndexToHScript(casterEntIndex as EntityIndex) as CDOTA_BaseNPC | undefined;
    const key = caster !== undefined && !caster.IsNull() ? caster.GetPlayerOwnerID() : casterEntIndex;
    counter.reset(key);
    for (let i = 0; i < hitsNeeded - 1; i++) counter.recordHit(key, hitsNeeded);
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
    /**
     * Id of the projectile that landed this hit (from `OnProjectileHitHandle`).
     * Selects THIS arrow's cast-time elemental roll instead of the ability-wide
     * one, so an overlapping later cast cannot repaint an in-flight arrow.
     * Omitted only on the handle-less fallback callback.
     */
    projectileId?: number;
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

    // Star-POV showcase (spec 2026-07-14 v2): hidden bias so the recorded
    // star (player 0's piloted hero) dominates. Tools + convar gated — real
    // matches never enter this branch.
    if (IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_star") ?? 0) > 0) {
        damage = starAdjustedDamage(
            damage,
            caster.GetPlayerOwnerID() === 0,
            target.GetPlayerOwnerID() === 0,
        );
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

    // Elemental arrows (R11): the element(s) were decided at cast time
    // (lib/elementalVisuals.ts#rollArrowVisualFor, stashed in arrowElementCharge)
    // so the arrow's look and its effect always agree. Apply exactly those.
    // The tuning values come off the fused bow when carried (its KV mirrors
    // every component value), else off the matching single bow. The lightning
    // element additionally grants the caster's next-arrow speed buff — handled
    // inside applyElementalEffect via lib/arrowSpeedBuff.ts.
    // Resolved per PROJECTILE when the hit site could identify it (see
    // lib/arrowElementCharge.ts), else by ability entindex as before.
    const chargedElements = arrowElementCharge.resolve(ability.entindex(), params.projectileId);
    if (chargedElements.length > 0) {
        const sourceItem =
            caster.FindItemInInventory(ELEMENTAL_BOW_ITEM) ??
            caster.FindItemInInventory("item_phoenix_shortbow") ??
            caster.FindItemInInventory("item_jotnar_warbow") ??
            caster.FindItemInInventory("item_raiju_longbow");
        if (sourceItem) {
            for (const element of chargedElements) {
                applyElementalEffect(element, sourceItem, caster, target, ability);
            }
        }
    }

    // Every-Nth counters are keyed by the caster's PLAYER id, not its entity
    // index: a class swap (ClassSelect's ReplaceHeroWith) gives the same player
    // a brand-new hero entity, which reset the progress and leaked/recycled the
    // old entindex key. The player id is stable for the whole match.
    const counterKey = caster.GetPlayerOwnerID();

    // Astral Compass — every 3rd hit, calls down a star for extra damage + mana regen.
    const astralCompass = caster.FindItemInInventory("item_astral_compass");
    if (astralCompass && !params.isFollowUpArrow) {
        const every = astralCompass.GetSpecialValueFor("hits_needed");
        if (astralCompassCounter.recordHit(counterKey, every)) {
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
        if (dualArrowCounter.recordHit(counterKey, every)) {
            resolveArrowHit({
                ability,
                caster,
                target,
                baseDamage: baseDamage * (dualArrows.GetSpecialValueFor("followup_damage_pct") / 100),
                isFollowUpArrow: true,
                // Same arrow, same charge — keeps the follow-up's elemental
                // behavior identical to the pre-per-projectile-keying version.
                projectileId: params.projectileId,
            });
        }
    }
}
