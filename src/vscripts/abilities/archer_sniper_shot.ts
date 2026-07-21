import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { arrowElementCharge } from "../lib/arrowElementCharge";
import { arrowAimDirection, consumeArrowLaunchSpeed, fireArrow, resolveHitRadius } from "../lib/arrowLaunch";
import { probeProjectileCallback } from "../lib/projectileCallbackProbe";
import { rollArrowVisualFor } from "../lib/elementalVisuals";

/**
 * Sniper's signature arrow — dossier: "Sniper Arrow (long range, 'enchanted
 * materials, northern archers' lore)" plus the WC3-lineage "Snipe" ancestor
 * ("arrow that starts slow and accelerates, unlimited range").
 *
 * DESIGN-FRESH simplification: the accelerating-projectile mechanic isn't
 * implemented (`ProjectileManager.CreateLinearProjectile` doesn't expose a
 * mid-flight velocity ramp without extra per-tick bookkeeping) — this ships
 * as a fixed-high-speed, long-range, high-damage single arrow instead. Noted
 * as a possible v2 enhancement in PLAN2-BUILD-TODO.md.
 */
const DEFAULT_HIT_RADIUS = 60;

@registerAbility()
export class archer_sniper_shot extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const origin = caster.GetAbsOrigin();
        const dir = arrowAimDirection(caster, this);
        // Raiju's Longbow's lightning proc may have sped up this arrow (consumed once per shot).
        const speed = consumeArrowLaunchSpeed(caster, this);
        // R11: one cast-time roll skins on proc + stashes the hit element(s).
        const roll = rollArrowVisualFor(caster, this);
        const projectile = fireArrow(caster, this, {
            abilityName: "archer_sniper_shot",
            origin,
            dir,
            speed,
            range: this.GetSpecialValueFor("range"),
            radius: resolveHitRadius(this.GetSpecialValueFor("hit_radius"), DEFAULT_HIT_RADIUS),
            effectName: roll.skin ?? "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
            visionRadius: 300,
        });
        arrowElementCharge.setForProjectile(projectile, roll.elements);
        caster.EmitSound("Hero_Mirana.ArrowCast");
    }

    /** See archer_arrow.ts — handle variant keys the elemental charge per projectile. */
    OnProjectileHitHandle(target: CDOTA_BaseNPC | undefined, _location: Vector, handle: ProjectileID): boolean {
        probeProjectileCallback("handle", "archer_sniper_shot");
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
        probeProjectileCallback("plain", "archer_sniper_shot");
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
