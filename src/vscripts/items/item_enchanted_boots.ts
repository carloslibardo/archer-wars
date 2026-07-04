import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_archer_boot_bonus";

/** Enchanted Boots — dossier: "+ move speed (rare tier)." Built from a recipe. */
@registerAbility()
export class item_enchanted_boots extends BaseItem {
    GetIntrinsicModifierName(): string {
        return "modifier_archer_boot_bonus";
    }
}
