import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_grapple_pull";
import { spawnHookTravelRope } from "./hookTravelRope";
import { resolveHitRadius } from "../lib/arrowLaunch";

const DEFAULT_HIT_RADIUS = 50;

/**
 * Shadow's Hook — dossier: "a point-target grapple/pull, not a damage nuke."
 * Clean-room note: the recovered public mirror reused Pudge's Meat Hook asset/texture
 * for this ability, but no assets or code from that are reused here — this is
 * an independent point-target grapple projectile that, on hitting the first
 * enemy hero, pulls them toward the caster via `modifier_grapple_pull`
 * (a from-scratch interval-driven pull, see that file).
 */
@registerAbility()
export class archer_hook extends BaseAbility {
    private travelRopeDestroy: (() => void) | undefined = undefined;

    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const target = this.GetCursorPosition();
        const diff = (target - origin) as Vector;
        diff.z = 0;
        const dir = diff.Normalized();
        const radius = resolveHitRadius(this.GetSpecialValueFor("hit_radius"), DEFAULT_HIT_RADIUS);

        ProjectileManager.CreateLinearProjectile({
            Ability: this,
            Source: caster,
            EffectName: "particles/units/heroes/hero_pudge/pudge_meathook.vpcf",
            vSpawnOrigin: (origin + dir * 60) as Vector,
            fDistance: this.GetSpecialValueFor("range"),
            fStartRadius: radius,
            fEndRadius: radius,
            vVelocity: (dir * this.GetSpecialValueFor("speed")) as Vector,
            iUnitTargetTeam: UnitTargetTeam.ENEMY,
            iUnitTargetType: UnitTargetType.HERO,
            bProvidesVision: true,
            iVisionRadius: 200,
        });
        caster.EmitSound("Hero_Pudge.RotatingHook");
        this.travelRopeDestroy = spawnHookTravelRope(
            caster,
            (origin + dir * 60) as Vector,
            dir,
            this.GetSpecialValueFor("speed"),
            this.GetSpecialValueFor("range"),
        );
        print("[GRAPPLE] hook cast — projectile launched");
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
        if (this.travelRopeDestroy) {
            this.travelRopeDestroy();
            this.travelRopeDestroy = undefined;
        }
        print(`[GRAPPLE] hook OnProjectileHit target=${target ? target.GetUnitName() : "nil"}`);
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
