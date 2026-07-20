import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_grapple_pull";
import { spawnHookTravelRope } from "./hookTravelRope";
import { resolveHitRadius } from "../lib/arrowLaunch";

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
const DEFAULT_HIT_RADIUS = 60;

function rotateFlatDirection(dir: Vector, degrees: number): Vector {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return Vector(dir.x * cos - dir.y * sin, dir.x * sin + dir.y * cos, 0) as Vector;
}

@registerAbility()
export class archer_grapple_volley extends BaseAbility {
    // One rope per volley projectile, tagged with the direction it was fired
    // along. Kept so a grab can tear down the rope of the hook that actually
    // landed (mirrors archer_hook.ts:40-54) and hand the visual off to
    // modifier_grapple_pull's reel chain; the other two expire on their own
    // travel timer. OnProjectileHit doesn't identify the projectile, so the
    // rope is resolved by matching the hit direction against the fired ones.
    private travelRopes: Array<{ dir: Vector; destroy: () => void }> = [];
    private castOrigin: Vector | undefined = undefined;

    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const target = this.GetCursorPosition();
        const baseDiff = (target - origin) as Vector;
        baseDiff.z = 0;
        const baseDir = baseDiff.Normalized();
        const speed = this.GetSpecialValueFor("speed");
        const range = this.GetSpecialValueFor("range");
        const radius = resolveHitRadius(this.GetSpecialValueFor("hit_radius"), DEFAULT_HIT_RADIUS);

        // Drop any ropes still tracked from a previous cast before re-arming.
        for (const rope of this.travelRopes) rope.destroy();
        this.travelRopes = [];
        this.castOrigin = origin;

        for (const angleDeg of VOLLEY_ANGLES_DEGREES) {
            const dir = rotateFlatDirection(baseDir, angleDeg);
            ProjectileManager.CreateLinearProjectile({
                Ability: this,
                Source: caster,
                EffectName: "particles/units/heroes/hero_pudge/pudge_meathook.vpcf",
                vSpawnOrigin: (origin + dir * 60) as Vector,
                fDistance: range,
                fStartRadius: radius,
                fEndRadius: radius,
                vVelocity: (dir * speed) as Vector,
                iUnitTargetTeam: UnitTargetTeam.ENEMY,
                iUnitTargetType: UnitTargetType.HERO,
                bProvidesVision: true,
                iVisionRadius: 200,
            });
            const destroy = spawnHookTravelRope(caster, (origin + dir * 60) as Vector, dir, speed, range);
            this.travelRopes.push({ dir, destroy });
        }
        caster.EmitSound("Hero_Pudge.RotatingHook");
    }

    /** Tear down the rope fired most directly at `location` (see travelRopes). */
    private destroyRopeTowards(location: Vector): void {
        if (this.travelRopes.length === 0 || this.castOrigin === undefined) return;
        const toHit = (location - this.castOrigin) as Vector;
        toHit.z = 0;
        const hitDir = toHit.Length2D() > 0 ? toHit.Normalized() : toHit;
        let bestIndex = 0;
        let bestDot = -2;
        for (let i = 0; i < this.travelRopes.length; i++) {
            const rope = this.travelRopes[i];
            const dot = rope.dir.x * hitDir.x + rope.dir.y * hitDir.y;
            if (dot > bestDot) {
                bestDot = dot;
                bestIndex = i;
            }
        }
        this.travelRopes[bestIndex].destroy();
        this.travelRopes.splice(bestIndex, 1);
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, location: Vector): boolean {
        if (!target) return true;
        this.destroyRopeTowards(location);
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
