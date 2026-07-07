import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_item_dual_arrows";

/**
 * Dual Arrows — Double Shot, every 4th arrow fires an extra reduced-damage arrow.
 *
 * The proc itself is resolved centrally in `lib/arrowHitPipeline.ts` (which
 * reads this item's `AbilityValues` off the caster's inventory on every arrow
 * hit). This class only needs to be a concrete, guaranteed-valid `item_lua` —
 * see PLAN2-BUILD-TODO.md §4 (the former `item_datadriven` zero-script approach
 * was unverified in a live VM).
 *
 * It DOES declare an intrinsic modifier so the passive shows a buff icon while
 * equipped — the 2026-07-06 playtest reported buying it produced "no buff
 * indicator" because a behaviourless passive is otherwise invisible.
 */
@registerAbility()
export class item_dual_arrows extends BaseItem {
    GetIntrinsicModifierName(): string {
        return "modifier_item_dual_arrows";
    }
}
