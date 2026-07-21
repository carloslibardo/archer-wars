import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { arrowElementCharge } from "../lib/arrowElementCharge";
import { arrowAimDirection, consumeArrowLaunchSpeed, fireArrow, resolveHitRadius } from "../lib/arrowLaunch";
import { probeProjectileCallback } from "../lib/projectileCallbackProbe";
import { explosiveChargeRegistry } from "../lib/explosiveChargeRegistrySingleton";
import { rollArrowVisualFor } from "../lib/elementalVisuals";

/**
 * Demolitionist's Explosive Arrow — dossier: "Ability1/2 = Explosive Arrow".
 * Deals normal arrow damage on hit (through the shared item pipeline, same as
 * every other basic arrow) and additionally plants a charge at the impact
 * point, to be detonated later by `archer_detonate`.
 */
const DEFAULT_HIT_RADIUS = 65;

@registerAbility()
export class archer_explosive_arrow extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const dir = arrowAimDirection(caster, this);
        // Raiju's Longbow's lightning proc may have sped up this arrow (consumed once per shot).
        const speed = consumeArrowLaunchSpeed(caster, this);
        // R11: one cast-time roll skins on proc + stashes the hit element(s).
        const roll = rollArrowVisualFor(caster, this);
        const projectile = fireArrow(caster, this, {
            abilityName: "archer_explosive_arrow",
            origin,
            dir,
            speed,
            range: this.GetSpecialValueFor("range"),
            radius: resolveHitRadius(this.GetSpecialValueFor("hit_radius"), DEFAULT_HIT_RADIUS),
            effectName: roll.skin ?? "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
            visionRadius: 200,
        });
        arrowElementCharge.setForProjectile(projectile, roll.elements);
        caster.EmitSound("Hero_Clinkz.StrafeCast");
    }

    /** See archer_arrow.ts — handle variant keys the elemental charge per projectile. */
    OnProjectileHitHandle(target: CDOTA_BaseNPC | undefined, location: Vector, handle: ProjectileID): boolean {
        probeProjectileCallback("handle", "archer_explosive_arrow");
        const caster = this.GetCaster();
        explosiveChargeRegistry.plant(caster.entindex(), { x: location.x, y: location.y, z: location.z });

        if (!target) {
            arrowElementCharge.clearProjectile(handle);
            return true;
        }
        resolveArrowHit({
            ability: this,
            caster,
            target,
            baseDamage: this.GetSpecialValueFor("damage"),
            projectileId: handle,
        });
        // Cleared only after the hit resolved — the charge is read inside.
        arrowElementCharge.clearProjectile(handle);
        return true;
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, location: Vector): boolean {
        probeProjectileCallback("plain", "archer_explosive_arrow");
        const caster = this.GetCaster();
        explosiveChargeRegistry.plant(caster.entindex(), { x: location.x, y: location.y, z: location.z });

        if (!target) return true;
        resolveArrowHit({
            ability: this,
            caster,
            target,
            baseDamage: this.GetSpecialValueFor("damage"),
        });
        return true;
    }
}
