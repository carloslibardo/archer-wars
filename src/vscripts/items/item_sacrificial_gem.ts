import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_blood_shield";

/**
 * Sacrificial Gem — dossier: "Active 'Blood Shield': sacrifice HP for
 * temporary armor." The HP cost is paid immediately at cast time; the armor
 * bonus is carried by `modifier_blood_shield` for `duration`.
 */
@registerAbility()
export class item_sacrificial_gem extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const hpCostPct = this.GetSpecialValueFor("hp_cost_pct");
        const hpCost = caster.GetHealth() * (hpCostPct / 100);

        caster.SetHealth(Math.max(1, caster.GetHealth() - hpCost));
        caster.AddNewModifier(caster, this, "modifier_blood_shield", {});
        caster.EmitSound("Hero_AbyssalUnderlord.FirestormCast");
    }
}
