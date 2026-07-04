import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import { explosiveChargeRegistry } from "../lib/explosiveChargeRegistrySingleton";

/**
 * Demolitionist's Detonate — dossier: "all previously-fired arrows explode
 * for AoE" (direct lineage from the WC3 Demolitionist's "Explode/Detonate").
 * No-target instant ability: drains every charge planted by
 * `archer_explosive_arrow` and deals AoE damage at each charge location.
 */
@registerAbility()
export class archer_detonate extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const radius = this.GetSpecialValueFor("radius");
        const damage = this.GetSpecialValueFor("damage");

        const charges = explosiveChargeRegistry.drainAll(caster.entindex());
        for (const charge of charges) {
            const point = Vector(charge.x, charge.y, charge.z) as Vector;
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
            const fx = ParticleManager.CreateParticle(
                "particles/units/heroes/hero_clinkz/clinkz_burning_army_explode.vpcf",
                ParticleAttachment.CUSTOMORIGIN,
                undefined,
            );
            ParticleManager.SetParticleControl(fx, 0, point);
        }

        caster.EmitSound("Hero_Clinkz.Strafe");
    }
}
