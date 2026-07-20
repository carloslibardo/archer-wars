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

        // Ward counterplay (2026-07-07 playtest ask): Locate — carried by every
        // class — also reveals enemy wards. Reveal is PERMANENT (invisibility
        // stripped, not a timed truesight): once spotted, the 1-HP ward is
        // clickable and dies to a single attack.
        const wards = FindUnitsInRadius(
            casterTeam,
            caster.GetAbsOrigin(),
            undefined,
            FIND_UNITS_EVERYWHERE,
            UnitTargetTeam.ENEMY,
            UnitTargetType.BASIC,
            UnitTargetFlags.NONE,
            0,
            false,
        );
        for (const unit of wards) {
            if (unit.GetUnitName() !== "npc_archer_ward") continue;
            unit.RemoveModifierByName("modifier_invisible");
            AddFOWViewer(casterTeam, unit.GetAbsOrigin(), 300, revealDuration, false);
            MinimapEvent(
                casterTeam, unit, unit.GetAbsOrigin().x, unit.GetAbsOrigin().y,
                MinimapEventType.ENEMY_TELEPORTING, 3,
            );
        }

        // "Hero_SlayerLocket.Activate" is not a real Dota soundevent (no such
        // hero/prefix) — swapped for the stock Dust of Appearance activate,
        // which matches the reveal fantasy.
        // TODO(vm): verify soundevent fires — no local validation possible
        caster.EmitSound("DOTA_Item.Dust.Activate");
    }
}
