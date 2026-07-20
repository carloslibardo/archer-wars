import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { arrowSpeedBuff } from "../lib/arrowSpeedBuff";
import { trackArrowLaunch } from "../bots/threatRegistrySingleton";
import { terrainLaunchAdjust } from "../lib/arenaManifest";
import { rollArrowVisualFor } from "../lib/elementalVisuals";

@registerAbility()
export class archer_arrow extends BaseAbility {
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
        // R11: one cast-time roll skins this arrow only on a proc and stashes the
        // element(s) its hit will apply (lib/elementalVisuals.ts).
        const arrowSkin = rollArrowVisualFor(caster, this);
        ProjectileManager.CreateLinearProjectile({
            Ability: this,
            Source: caster,
            EffectName: arrowSkin ?? "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
            vSpawnOrigin: (origin + dir * 60) as Vector,
            fDistance: adj.distance,
            fStartRadius: 70,
            fEndRadius: 70,
            vVelocity: (dir * adj.speed) as Vector,
            iUnitTargetTeam: UnitTargetTeam.ENEMY,
            iUnitTargetType: UnitTargetType.HERO,
            bProvidesVision: true,
            iVisionRadius: 200,
        });
        trackArrowLaunch({ ability: this, caster, abilityName: "archer_arrow", origin, dir, radius: 70, speed: adj.speed, distance: adj.distance });
        caster.EmitSound("Hero_WindRunner.Powershot");
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
        if (!target) return true; // max distance reached
        resolveArrowHit({
            ability: this,
            caster: this.GetCaster(),
            target,
            baseDamage: this.GetSpecialValueFor("damage"),
        });
        return true; // first hero hit consumes the arrow
    }
}
