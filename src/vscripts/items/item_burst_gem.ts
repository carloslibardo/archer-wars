import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_burst";

/** Burst Gem — dossier: "Active 'Burst': temporary movement speed." */
@registerAbility()
export class item_burst_gem extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        caster.AddNewModifier(caster, this, "modifier_burst", {});
        caster.EmitSound("Hero_Bloodseeker.BloodBathHeal");
    }
}
