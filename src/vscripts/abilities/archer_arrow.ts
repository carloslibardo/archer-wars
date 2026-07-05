import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { trackArrowLaunch } from "../bots/threatRegistrySingleton";
import { arrowSpeedBuff } from "../lib/arrowSpeedBuff";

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
        const speed = this.GetSpecialValueFor("speed") * arrowSpeedBuff.consume(caster.entindex());
        ProjectileManager.CreateLinearProjectile({
            Ability: this,
            Source: caster,
            EffectName: "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
            vSpawnOrigin: (origin + dir * 60) as Vector,
            fDistance: this.GetSpecialValueFor("range"),
            fStartRadius: 70,
            fEndRadius: 70,
            vVelocity: (dir * speed) as Vector,
            iUnitTargetTeam: UnitTargetTeam.ENEMY,
            iUnitTargetType: UnitTargetType.HERO,
            bProvidesVision: true,
            iVisionRadius: 200,
        });
        trackArrowLaunch({ ability: this, caster, abilityName: "archer_arrow", origin, dir, radius: 70, speed });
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
