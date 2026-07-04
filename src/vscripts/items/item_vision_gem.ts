import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";

/**
 * Vision Gem — dossier: "Active 'Improved Sight': extends day/night vision."
 * Implemented via direct vision-range setters + a revert timer rather than a
 * modifier, since it's a self-buff with no other gameplay hooks needed.
 */
@registerAbility()
export class item_vision_gem extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const bonus = this.GetSpecialValueFor("vision_bonus");
        const duration = this.GetSpecialValueFor("duration");

        const originalDay = caster.GetDayTimeVisionRange();
        const originalNight = caster.GetNightTimeVisionRange();

        caster.SetDayTimeVisionRange(originalDay + bonus);
        caster.SetNightTimeVisionRange(originalNight + bonus);

        Timers.CreateTimer(duration, () => {
            if (caster.IsNull()) return;
            caster.SetDayTimeVisionRange(originalDay);
            caster.SetNightTimeVisionRange(originalNight);
        });

        caster.EmitSound("Hero_Bounty_Hunter.Track");
    }
}
