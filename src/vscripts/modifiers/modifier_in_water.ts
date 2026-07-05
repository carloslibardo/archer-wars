import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import { ARENA, currentVectorAt } from "../lib/arenaManifest";

const THINK = 0.2;

/**
 * Applied by modifier_terrain_tracker while a hero stands in the river moat.
 * -shallowPct move speed, plus a gentle clockwise current that nudges the
 * hero along the ring each think (server-side SetAbsOrigin — kept small to
 * avoid prediction desync).
 */
@registerModifier()
export class modifier_in_water extends BaseModifier {
  DeclareFunctions(): ModifierFunction[] {
    return [ModifierFunction.MOVESPEED_BONUS_PERCENTAGE];
  }

  GetModifierMoveSpeedBonus_Percentage(): number {
    return -ARENA.slow.shallowPct;
  }

  OnCreated(): void {
    if (IsServer()) this.StartIntervalThink(THINK);
  }

  OnIntervalThink(): void {
    if (!IsServer()) return;
    const parent = this.GetParent();
    const p = parent.GetAbsOrigin();
    const [vx, vy] = currentVectorAt([p.x, p.y]);
    if (vx === 0 && vy === 0) return;
    const np = (p + (Vector(vx, vy, 0) * THINK)) as Vector;
    parent.SetAbsOrigin(np);
  }

  IsHidden(): boolean { return true; }
  IsPurgable(): boolean { return false; }
}
