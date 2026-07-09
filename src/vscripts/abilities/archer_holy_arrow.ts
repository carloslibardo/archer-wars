import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { threatRegistry } from "../bots/threatRegistrySingleton";

/**
 * Holy Arrow / "Comet Arrow" — dossier: "750/1250 damage across 2 levels,
 * 60s cooldown, range 2000/3000... the wiki's 'powerful flaming boulder'."
 * Ultimate for Assault, Sniper, and Demolitionist — Shadow does NOT get this
 * ability (dossier line 38: "on Assault/Sniper/Demolitionist but not Shadow").
 *
 * Implemented as a delayed point-target AoE impact (a "boulder falling from
 * the sky") rather than a fast linear projectile, to sell the "flaming
 * boulder" flavor — deliberately bypasses `lib/arrowHitPipeline.ts` (ults
 * don't proc on-hit arrow items in this design, see that file's header note).
 */
@registerAbility()
export class archer_holy_arrow extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const point = this.GetCursorPosition();
        const impactDelay = this.GetSpecialValueFor("impact_delay");
        const radius = this.GetSpecialValueFor("radius");
        const damage = this.GetSpecialValueFor("damage");

        const fx = ParticleManager.CreateParticle(
            "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
            ParticleAttachment.CUSTOMORIGIN,
            undefined,
        );
        ParticleManager.SetParticleControl(fx, 0, point);
        caster.EmitSound("Hero_WitchDoctor.MaledictImpact");
        // Register the delayed impact zone so bots can flee its radius before it lands.
        threatRegistry.track({
            kind: "zone",
            abilityName: "archer_holy_arrow",
            casterPlayerId: caster.GetPlayerOwnerID(),
            center: { x: point.x, y: point.y },
            radius,
            impactAt: GameRules.GetGameTime() + impactDelay,
            firedAt: GameRules.GetGameTime(),
        });

        Timers.CreateTimer(impactDelay, () => {
            const enemies = FindUnitsInRadius(
                caster.GetTeamNumber(),
                point,
                undefined,
                radius,
                UnitTargetTeam.ENEMY,
                UnitTargetType.HERO,
                UnitTargetFlags.NONE,
                0,
                false,
            );
            for (const enemy of enemies) {
                ApplyDamage({
                    victim: enemy,
                    attacker: caster,
                    damage,
                    damage_type: DamageTypes.MAGICAL,
                    ability: this,
                });
            }
            // TEMP qgate instrumentation (remove once holy_arrow gate FAIL is
            // root-caused): how many enemies the impact actually hit + where.
            print(
                `[DBG-HOLY] impact at ${Math.floor(point.x)},${Math.floor(point.y)} enemies=${enemies.length} dmg=${damage}`,
            );
            ParticleManager.DestroyParticle(fx, false);
            ParticleManager.ReleaseParticleIndex(fx);
        });
    }
}
