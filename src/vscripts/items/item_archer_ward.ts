import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";

/**
 * Ward — "Placeable, gives sight, lasts 2 minutes." Point-target single-use
 * consumable that spawns a stationary vision-granting ward unit, matching
 * vanilla Dota's own Observer Ward pattern. 2026-07-07 playtest overhaul:
 * real ward model (npc_archer_ward, not the invisiblebox scout bird), true
 * consumable (SpendCharge + ItemPermanent 0 destroys the item — the old
 * SetCurrentCharges(0) left it castable forever), and spawned invisible so
 * the enemy counterplay is Locate's ward-reveal, not eyesight.
 */
@registerAbility()
export class item_archer_ward extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const point = this.GetCursorPosition();
        const duration = this.GetSpecialValueFor("duration");
        const visionRadius = this.GetSpecialValueFor("vision_radius");

        const ward = CreateUnitByName("npc_archer_ward", point, false, caster, caster, caster.GetTeam());
        if (ward) {
            // CreateUnitByName's owner params don't reliably stick GetOwner()
            // for a summoned creature — an explicit SetOwner is required (see
            // the matching fix + comment in archer_scout_bird.ts, which hit
            // the exact same "no live ward owned by caster" quality-gate
            // failure for lack of this call).
            ward.SetOwner(caster);
            ward.AddNewModifier(caster, undefined, "modifier_invisible", {});
            ward.SetDayTimeVisionRange(visionRadius);
            ward.SetNightTimeVisionRange(visionRadius);
            Timers.CreateTimer(duration, () => {
                if (!ward.IsNull()) ward.ForceKill(false);
            });
        }

        this.SpendCharge(0);
    }
}
