import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_vision_gem";

/**
 * Vision Gem — dossier: "Active 'Improved Sight': extends day/night vision."
 * The buff itself lives in `modifiers/modifier_vision_gem.ts` (a duration
 * modifier declaring BONUS_DAY_VISION / BONUS_NIGHT_VISION), which replaced an
 * absolute save/restore pair that corrupted the base vision range on re-cast.
 * All numbers still come from this item's AbilityValues.
 */
@registerAbility()
export class item_vision_gem extends BaseItem {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        caster.AddNewModifier(caster, this, "modifier_vision_gem", {
            duration: this.GetSpecialValueFor("duration"),
        });

        // "Hero_Bounty_Hunter.Track" is not a valid soundevent name — the stock
        // prefix has no underscore inside the hero token.
        // TODO(vm): verify soundevent fires — no local validation possible
        caster.EmitSound("Hero_BountyHunter.Track");
    }
}
