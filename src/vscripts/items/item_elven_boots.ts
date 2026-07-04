import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_archer_boot_bonus";

/** Elven Boots — dossier: "+ movement speed (component)." */
@registerAbility()
export class item_elven_boots extends BaseItem {
    GetIntrinsicModifierName(): string {
        return "modifier_archer_boot_bonus";
    }
}
