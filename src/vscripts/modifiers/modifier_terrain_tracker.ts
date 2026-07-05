import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import { zoneAt } from "../lib/arenaManifest";

const THINK = 0.2;

/**
 * One hidden per-hero brain: polls the hero's zone every THINK seconds and
 * toggles the terrain effect modifiers on transitions. Centralizing the
 * enter/leave logic here keeps modifier_in_water / modifier_high_ground dumb.
 */
@registerModifier()
export class modifier_terrain_tracker extends BaseModifier {
  OnCreated(): void {
    if (IsServer()) this.StartIntervalThink(THINK);
  }

  OnIntervalThink(): void {
    if (!IsServer()) return;
    const h = this.GetParent();
    const p = h.GetAbsOrigin();
    const z = zoneAt([p.x, p.y]);
    this.toggle(h, "modifier_in_water", z === "shallow" || z === "deep");
    this.toggle(h, "modifier_high_ground", z === "plateau");
  }

  private toggle(h: CDOTA_BaseNPC, name: string, want: boolean): void {
    const has = h.HasModifier(name);
    if (want && !has) {
      h.AddNewModifier(h, undefined, name, {});
    } else if (!want && has) {
      h.RemoveModifierByName(name);
    }
  }

  IsHidden(): boolean { return true; }
  IsPurgable(): boolean { return false; }
}
