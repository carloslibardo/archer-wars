import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";

/**
 * Locate — dossier: "reveals all enemies for a short duration... the wiki's
 * 'ability that recharges every 10 seconds or so that briefly shows the
 * location of everyone'." Shared by all 4 archers.
 *
 * Implemented as a brief team-vision grant at every enemy hero's current
 * position, rather than a persistent reveal flag — this is the anti-hide
 * mechanic called out in the design spec ("Innate radar").
 */
@registerAbility()
export class archer_locate extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const casterTeam = caster.GetTeamNumber();
        const revealRadius = this.GetSpecialValueFor("reveal_radius");
        const revealDuration = this.GetSpecialValueFor("reveal_duration");

        const enemies = FindUnitsInRadius(
            casterTeam,
            caster.GetAbsOrigin(),
            undefined,
            FIND_UNITS_EVERYWHERE,
            UnitTargetTeam.ENEMY,
            UnitTargetType.HERO,
            UnitTargetFlags.NONE,
            0,
            false,
        );

        for (const enemy of enemies) {
            AddFOWViewer(casterTeam, enemy.GetAbsOrigin(), revealRadius, revealDuration, false);
        }

        caster.EmitSound("Hero_SlayerLocket.Activate");
    }
}
