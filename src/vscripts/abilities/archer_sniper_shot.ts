import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { resolveArrowHit } from "../lib/arrowHitPipeline";
import { arrowSpeedBuff } from "../lib/arrowSpeedBuff";
import { trackArrowLaunch } from "../bots/threatRegistrySingleton";
import { terrainLaunchAdjust } from "../lib/arenaManifest";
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
@registerAbility()
export class archer_sniper_shot extends BaseAbility {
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
            fStartRadius: 60,
            fEndRadius: 60,
            vVelocity: (dir * adj.speed) as Vector,
            iUnitTargetTeam: UnitTargetTeam.ENEMY,
            iUnitTargetType: UnitTargetType.HERO,
            bProvidesVision: true,
            iVisionRadius: 300,
        });
        trackArrowLaunch({ ability: this, caster, abilityName: "archer_sniper_shot", origin, dir, radius: 60, speed: adj.speed, distance: adj.distance });
        caster.EmitSound("Hero_Mirana.ArrowCast");
    }

    OnProjectileHit(target: CDOTA_BaseNPC | undefined, _location: Vector): boolean {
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
