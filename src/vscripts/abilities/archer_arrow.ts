import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { arrowElementCharge } from "../lib/arrowElementCharge";
import { arrowAimDirection, consumeArrowLaunchSpeed, fireArrow, resolveHitRadius } from "../lib/arrowLaunch";
import { probeProjectileCallback } from "../lib/projectileCallbackProbe";
import { rollArrowVisualFor } from "../lib/elementalVisuals";

const DEFAULT_HIT_RADIUS = 70;

@registerAbility()
export class archer_arrow extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const dir = arrowAimDirection(caster, this);
        // Raiju's Longbow's lightning proc may have sped up this arrow (consumed once per shot).
        const speed = consumeArrowLaunchSpeed(caster, this);
        // R11: one cast-time roll skins this arrow only on a proc and stashes the
        // element(s) its hit will apply (lib/elementalVisuals.ts).
        const roll = rollArrowVisualFor(caster, this);
        const projectile = fireArrow(caster, this, {
            abilityName: "archer_arrow",
            origin,
            dir,
            speed,
            range: this.GetSpecialValueFor("range"),
            radius: resolveHitRadius(this.GetSpecialValueFor("hit_radius"), DEFAULT_HIT_RADIUS),
            effectName: roll.skin ?? "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
            visionRadius: 200,
        });
        // Key the roll to THIS projectile so a follow-up cast cannot repaint it.
        arrowElementCharge.setForProjectile(projectile, roll.elements);
        caster.EmitSound("Hero_WindRunner.Powershot");
    }

    /**
     * The ONLY projectile-hit hook these abilities may define.
     *
     * This class used to declare `OnProjectileHit` alongside it as a "safety
     * net", on the assumption that the engine calls exactly one of the two. It
     * does not — a 2026-07-21 smoke run showed both firing for every single
     * arrow, in strict plain→handle order at an identical game time, with the
     * per-variant totals locked in lockstep. That made `resolveArrowHit` run
     * twice per hit: double damage, double lifesteal, two Marksman's Luck crit
     * rolls, two Mana Siphon rolls and every-Nth item counters advancing at
     * twice the intended rate.
     *
     * The Handle variant is the one to keep: it is the only hook that receives
     * the projectile id, which is what keys the per-projectile elemental charge.
     * `__tests__/projectileCallbackProbe.test.ts` fails if `OnProjectileHit`
     * ever comes back on one of these four classes.
     */
    OnProjectileHitHandle(target: CDOTA_BaseNPC | undefined, _location: Vector, handle: ProjectileID): boolean {
        probeProjectileCallback("handle", "archer_arrow");
        if (!target) {
            arrowElementCharge.clearProjectile(handle); // max distance reached
            return true;
        }
        resolveArrowHit({
            ability: this,
            caster: this.GetCaster(),
            target,
            baseDamage: this.GetSpecialValueFor("damage"),
            projectileId: handle,
        });
        // Cleared only after the hit resolved — the charge is read inside.
        arrowElementCharge.clearProjectile(handle);
        return true; // first hero hit consumes the arrow
    }

}
