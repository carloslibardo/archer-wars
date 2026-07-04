import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_archer_fade";

/**
 * Fade — dossier: "0.75s invisibility, 15s cooldown... allowing her to dodge
 * arrows... will still take damage if revealed with a gem." Shared by all 4
 * archers (see `modifiers/modifier_archer_fade.ts` for the actual state grant).
 */
@registerAbility()
export class archer_fade extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const duration = this.GetSpecialValueFor("duration");
        caster.AddNewModifier(caster, this, "modifier_archer_fade", { duration });
        caster.EmitSound("Hero_Bounty_Hunter.Jinada.Activate");
    }
}
