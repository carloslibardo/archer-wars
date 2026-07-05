import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

const HIGH_GROUND_VISION_BONUS = 300;

/**
 * Applied by modifier_terrain_tracker while a hero stands on the central
 * plateau. Backstop for the flat placeholder map (real elevation makes the
 * engine block uphill sight natively once terrain is generated); this grants
 * a bonus vision radius so the king-of-hill reads even before that.
 * Uses direct setters + revert on destroy (same pattern as item_vision_gem).
 */
@registerModifier()
export class modifier_high_ground extends BaseModifier {
  private savedDay = 0;
  private savedNight = 0;

  OnCreated(): void {
    if (!IsServer()) return;
    const h = this.GetParent();
    this.savedDay = h.GetDayTimeVisionRange();
    this.savedNight = h.GetNightTimeVisionRange();
    h.SetDayTimeVisionRange(this.savedDay + HIGH_GROUND_VISION_BONUS);
    h.SetNightTimeVisionRange(this.savedNight + HIGH_GROUND_VISION_BONUS);
  }

  OnDestroy(): void {
    if (!IsServer()) return;
    const h = this.GetParent();
    h.SetDayTimeVisionRange(this.savedDay);
    h.SetNightTimeVisionRange(this.savedNight);
  }

  IsHidden(): boolean { return true; }
  IsPurgable(): boolean { return false; }
}
