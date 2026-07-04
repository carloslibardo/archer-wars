import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/**
 * Eagle Eye's intrinsic passive — dossier: "Passive true sight vs invisible
 * units/wards; drops on death." The drop-on-death half lives in
 * `systems/deathDrops.ts` (listens on the same `entity_killed` event GameMode
 * already hooks); this modifier only grants the true-sight state while held.
 */
@registerModifier()
export class modifier_eagle_eye extends BaseModifier {
    CheckState(): Partial<Record<ModifierState, boolean>> {
        return {
            [ModifierState.TRUE_SIGHT]: true,
        };
    }

    IsHidden(): boolean {
        return true;
    }

    IsPurgable(): boolean {
        return false;
    }
}
