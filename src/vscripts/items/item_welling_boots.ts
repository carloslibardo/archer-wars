import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_archer_boot_bonus";

/** Welling Boots (`wov`) — dossier: "+ move speed, + health." Built from a recipe. */
@registerAbility()
export class item_welling_boots extends BaseItem {
    GetIntrinsicModifierName(): string {
        return "modifier_archer_boot_bonus";
    }
}
