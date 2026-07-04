import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_grapple_pull";

/**
 * Pull Gem — dossier: "Active: pull targeted player toward you." Reuses the
 * same `modifier_grapple_pull` motion controller as Shadow's Hook, anchored
 * on the caster's own position.
 */
@registerAbility()
export class item_pull_gem extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const target = this.GetCursorTarget();
        if (!target) return;

        const anchor = caster.GetAbsOrigin();
        target.AddNewModifier(caster, this, "modifier_grapple_pull", {
            anchorX: anchor.x,
            anchorY: anchor.y,
            anchorZ: anchor.z,
            duration: this.GetSpecialValueFor("pull_duration"),
        });
        caster.EmitSound("Hero_Pudge.RotatingHook");
    }
}
