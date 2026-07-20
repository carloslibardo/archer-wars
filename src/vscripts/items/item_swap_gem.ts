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
        // A raw SetAbsOrigin can drop either unit inside terrain/another unit's
        // hull (the two archers rarely stand on equally clear ground) — settle
        // both to the nearest valid spot, same as modifier_grapple_pull's
        // OnDestroy does after its reel.
        FindClearSpaceForUnit(caster, caster.GetAbsOrigin(), true);
        FindClearSpaceForUnit(target, target.GetAbsOrigin(), true);

        caster.EmitSound("Hero_Puck.Phase.Cast");
        target.EmitSound("Hero_Puck.Phase.Cast");
    }
}
