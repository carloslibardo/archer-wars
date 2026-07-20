import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_grapple_pull";
import { spawnHookTravelRope } from "./hookTravelRope";

/**
 * Shadow's ultimate, "Grapple Volley" — DESIGN-FRESH. The dossier explicitly
 * flags Shadow's kit as having no traceable WC3 ultimate ancestor (item 9 in
 * Unknowns) and Shadow doesn't get Holy Arrow (the other 3 archers' ult),
 * so this remake gives Shadow an empowered version of its own signature
 * ability instead: a 3-hook frontal cone, each hook pulling the first enemy
 * it hits toward the caster (reuses `modifier_grapple_pull`, same as the
 * single-target `archer_hook`).
 */
const VOLLEY_ANGLES_DEGREES = [-20, 0, 20];

function rotateFlatDirection(dir: Vector, degrees: number): Vector {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return Vector(dir.x * cos - dir.y * sin, dir.x * sin + dir.y * cos, 0) as Vector;
}

@registerAbility()
export class archer_grapple_volley extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const target = this.GetCursorPosition();
        const baseDiff = (target - origin) as Vector;
        baseDiff.z = 0;
        const baseDir = baseDiff.Normalized();
        const speed = this.GetSpecialValueFor("speed");
        const range = this.GetSpecialValueFor("range");

        for (const angleDeg of VOLLEY_ANGLES_DEGREES) {
            const dir = rotateFlatDirection(baseDir, angleDeg);
            ProjectileManager.CreateLinearProjectile({
                Ability: this,
                Source: caster,
                EffectName: "particles/units/heroes/hero_pudge/pudge_meathook.vpcf",
                vSpawnOrigin: (origin + dir * 60) as Vector,
                fDistance: range,
                fStartRadius: 60,
                fEndRadius: 60,
                vVelocity: (dir * speed) as Vector,
                iUnitTargetTeam: UnitTargetTeam.ENEMY,
                iUnitTargetType: UnitTargetType.HERO,
                bProvidesVision: true,
                iVisionRadius: 200,
            });
            spawnHookTravelRope(caster, (origin + dir * 60) as Vector, dir, speed, range);
        }
        caster.EmitSound("Hero_Pudge.RotatingHook");
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
        if (!target) return true;
        const caster = this.GetCaster();
        const anchor = caster.GetAbsOrigin();
        ApplyDamage({
            victim: target,
            attacker: caster,
            damage: this.GetSpecialValueFor("damage"),
            damage_type: DamageTypes.MAGICAL,
            ability: this,
        });
        target.AddNewModifier(caster, this, "modifier_grapple_pull", {
            anchorX: anchor.x,
            anchorY: anchor.y,
            anchorZ: anchor.z,
            duration: this.GetSpecialValueFor("pull_duration"),
            stunDuration: this.GetSpecialValueFor("stun_duration"),
        });
        return true;
    }
}
