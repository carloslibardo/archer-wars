import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { arrowSpeedBuff } from "../lib/arrowSpeedBuff";
import { trackArrowLaunch } from "../bots/threatRegistrySingleton";
import { explosiveChargeRegistry } from "../lib/explosiveChargeRegistrySingleton";
import { terrainLaunchAdjust } from "../lib/arenaManifest";
import { rollArrowVisualFor } from "../lib/elementalVisuals";

/**
 * Demolitionist's Explosive Arrow — dossier: "Ability1/2 = Explosive Arrow".
 * Deals normal arrow damage on hit (through the shared item pipeline, same as
 * every other basic arrow) and additionally plants a charge at the impact
 * point, to be detonated later by `archer_detonate`.
 */
@registerAbility()
export class archer_explosive_arrow extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const target = this.GetCursorPosition();
        const diff = (target - origin) as Vector;
        diff.z = 0;
        const dir = diff.Normalized();
        // Raiju's Longbow's lightning proc may have sped up this arrow (consumed once per shot).
        const baseSpeed = this.GetSpecialValueFor("speed") * arrowSpeedBuff.consume(caster.entindex());
        const range = this.GetSpecialValueFor("range");
        const adj = terrainLaunchAdjust({
            origin: [origin.x, origin.y],
            dir: [dir.x, dir.y],
            range,
            speed: baseSpeed,
        });

        // R11: one cast-time roll skins on proc + stashes the hit element(s).
        const arrowSkin = rollArrowVisualFor(caster, this);
        ProjectileManager.CreateLinearProjectile({
            Ability: this,
            Source: caster,
            EffectName: arrowSkin ?? "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
            vSpawnOrigin: (origin + dir * 60) as Vector,
            fDistance: adj.distance,
            fStartRadius: 65,
            fEndRadius: 65,
            vVelocity: (dir * adj.speed) as Vector,
            iUnitTargetTeam: UnitTargetTeam.ENEMY,
            iUnitTargetType: UnitTargetType.HERO,
            bProvidesVision: true,
            iVisionRadius: 200,
        });
        trackArrowLaunch({ ability: this, caster, abilityName: "archer_explosive_arrow", origin, dir, radius: 65, speed: adj.speed, distance: adj.distance });
        caster.EmitSound("Hero_Clinkz.StrafeCast");
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, location: Vector): boolean {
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
