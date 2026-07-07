import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/**
 * Dual Arrows' visible-presence buff. The item's actual Double-Shot proc is
 * resolved centrally in `lib/arrowHitPipeline.ts` (which reads the item off the
 * caster's inventory), so this modifier grants NO stats — it exists purely so a
 * buff icon appears on the hero, confirming the passive is equipped and active
 * (2026-07-06 playtest read a bought-but-silent passive as "nothing happened").
 *
 * As an item intrinsic modifier the engine draws the buff with the owning
 * item's icon automatically, so no GetTexture override is needed.
 */
@registerModifier()
export class modifier_item_dual_arrows extends BaseModifier {
    IsHidden(): boolean {
        return false;
    }

    IsPurgable(): boolean {
        return false;
    }
}
