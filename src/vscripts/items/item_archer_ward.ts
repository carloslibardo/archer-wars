import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";

/**
 * Ward — dossier: "Placeable, gives sight, lasts 5 minutes." Point-target
 * consumable that spawns a stationary vision-granting unit and consumes
 * itself, matching vanilla Dota's own Observer Ward pattern.
 */
@registerAbility()
export class item_archer_ward extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const point = this.GetCursorPosition();
        const duration = this.GetSpecialValueFor("duration");
        const visionRadius = this.GetSpecialValueFor("vision_radius");

        const ward = CreateUnitByName("npc_archer_scout_bird", point, false, caster, caster, caster.GetTeam());
        if (ward) {
            ward.SetDayTimeVisionRange(visionRadius);
            ward.SetNightTimeVisionRange(visionRadius);
            Timers.CreateTimer(duration, () => {
                if (!ward.IsNull()) ward.ForceKill(false);
            });
        }

        this.SetCurrentCharges(0);
    }
}
