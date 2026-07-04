import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_eagle_eye";

/**
 * Eagle Eye — dossier: "Passive true sight vs invisible units/wards; drops
 * on death." The true-sight half is this item's intrinsic modifier; the
 * drop-on-death half is handled by `systems/deathDrops.ts` (which listens on
 * the same `entity_killed` event GameMode already hooks and checks for this
 * item name specifically).
 */
@registerAbility()
export class item_eagle_eye extends BaseItem {
    GetIntrinsicModifierName(): string {
        return "modifier_eagle_eye";
    }
}
