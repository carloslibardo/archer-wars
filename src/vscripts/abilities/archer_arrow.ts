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
     * Preferred callback: it is the only projectile-hit hook that identifies the
     * projectile, which is what keys the elemental charge. The engine calls
     * exactly one of the two, so `OnProjectileHit` below stays as a safety net.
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

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
        probeProjectileCallback("plain", "archer_arrow");
        if (!target) return true;
        resolveArrowHit({
            ability: this,
            caster: this.GetCaster(),
            target,
            baseDamage: this.GetSpecialValueFor("damage"),
        });
        return true;
    }
}
