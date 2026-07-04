import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";

/** Swap Gem — dossier: "Active: swap location with targeted player." */
@registerAbility()
export class item_swap_gem extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const target = this.GetCursorTarget();
        if (!target) return;

        const casterOrigin = caster.GetAbsOrigin();
        const targetOrigin = target.GetAbsOrigin();
        caster.SetAbsOrigin(targetOrigin);
        target.SetAbsOrigin(casterOrigin);

        caster.EmitSound("Hero_Puck.Phase.Cast");
        target.EmitSound("Hero_Puck.Phase.Cast");
    }
}
