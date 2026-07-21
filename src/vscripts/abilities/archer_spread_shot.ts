import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { arrowElementCharge } from "../lib/arrowElementCharge";
import { arrowAimDirection, consumeArrowLaunchSpeed, fireArrow, resolveHitRadius } from "../lib/arrowLaunch";
import { probeProjectileCallback } from "../lib/projectileCallbackProbe";
import { rollArrowVisualFor } from "../lib/elementalVisuals";

/**
 * Assault's Spread Shot — dossier: "3-arrow frontal cone" (Ability3 in the
 * leaked source's per-archer table; the remake unifies it onto the shared
 * Ability2/"signature arrow" slot, see PLAN2-BUILD-TODO.md for the slot-layout
 * rationale). Damage numbers are WC3-lineage-directional (dossier: WC3 Assault
 * "Spread Shot, 150→350 dmg each") since the Dota-side numeric value wasn't
 * separately recovered — flagged DESIGN-FRESH for exact balance.
 */
const SPREAD_ANGLES_DEGREES = [-15, 0, 15];
const DEFAULT_HIT_RADIUS = 65;

/** Rotates a flat (z=0) direction vector around the vertical axis by `degrees`. */
function rotateFlatDirection(dir: Vector, degrees: number): Vector {
    const radians = (degrees * Math.PI) / 180;
    const cos = Math.cos(radians);
    const sin = Math.sin(radians);
    return Vector(dir.x * cos - dir.y * sin, dir.x * sin + dir.y * cos, 0) as Vector;
}

@registerAbility()
export class archer_spread_shot extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const baseDir = arrowAimDirection(caster, this);
        // Raiju's Longbow's lightning proc may have sped up this cast — consumed
        // once and shared across all 3 cone arrows of this single shot.
        const speed = consumeArrowLaunchSpeed(caster, this);
        const range = this.GetSpecialValueFor("range");
        const radius = resolveHitRadius(this.GetSpecialValueFor("hit_radius"), DEFAULT_HIT_RADIUS);
        // R11: one shared roll for the whole cone — all 3 arrows get the same
        // skin + the same stashed element(s), decided once here.
        const roll = rollArrowVisualFor(caster, this);

        // fireArrow terrain-adjusts per call, i.e. per cone arrow: each heading
        // meets different ruins/cliffs, so each must clamp on its own line.
        for (const angleDeg of SPREAD_ANGLES_DEGREES) {
            const dir = rotateFlatDirection(baseDir, angleDeg);
            const projectile = fireArrow(caster, this, {
                abilityName: "archer_spread_shot",
                origin,
                dir,
                speed,
                range,
                radius,
                effectName: roll.skin ?? "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
                visionRadius: 200,
            });
            arrowElementCharge.setForProjectile(projectile, roll.elements);
        }
        caster.EmitSound("Hero_WindRunner.Powershot");
    }

    /** See archer_arrow.ts — handle variant keys the elemental charge per projectile. */
    OnProjectileHitHandle(target: CDOTA_BaseNPC | undefined, _location: Vector, handle: ProjectileID): boolean {
        probeProjectileCallback("handle", "archer_spread_shot");
        if (!target) {
            arrowElementCharge.clearProjectile(handle);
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
        return true;
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
        probeProjectileCallback("plain", "archer_spread_shot");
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
