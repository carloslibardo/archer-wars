import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";

@registerAbility()
export class archer_arrow extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const target = this.GetCursorPosition();
        const diff = (target - origin) as Vector;
        diff.z = 0;
        const dir = diff.Normalized();
        ProjectileManager.CreateLinearProjectile({
            Ability: this,
            Source: caster,
            EffectName: "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
            vSpawnOrigin: (origin + dir * 60) as Vector,
            fDistance: this.GetSpecialValueFor("range"),
            fStartRadius: 70,
            fEndRadius: 70,
            vVelocity: (dir * this.GetSpecialValueFor("speed")) as Vector,
            iUnitTargetTeam: UnitTargetTeam.ENEMY,
            iUnitTargetType: UnitTargetType.HERO,
            bProvidesVision: true,
            iVisionRadius: 200,
        });
        caster.EmitSound("Hero_WindRunner.Powershot");
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
        if (!target) return true; // max distance reached
        ApplyDamage({
            victim: target,
            attacker: this.GetCaster(),
            damage: this.GetSpecialValueFor("damage"),
            damage_type: DamageTypes.PURE,
            ability: this,
        });
        return true; // first hero hit consumes the arrow
    }
}
