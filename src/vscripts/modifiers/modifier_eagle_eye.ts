import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/**
 * Eagle Eye's intrinsic passive — dossier: "Passive true sight vs invisible
 * units/wards; drops on death." The drop-on-death half lives in
 * `systems/deathDrops.ts` (listens on the same `entity_killed` event GameMode
 * already hooks); this modifier grants the bonus-vision half of the intent.
 *
 * NOTE: there is no `ModifierState` member (nor any `GetModifier*`
 * true-sight-grant hook) exposed by `@moddota/dota-lua-types` 4.38.2 for
 * making a unit see invisible units/wards — that is not a per-unit
 * Lua-scriptable state in this engine version (see `ModifierState` in
 * `enums-normalized.generated.d.ts`: only `PROVIDES_VISION` and
 * `TRUESIGHT_IMMUNE` exist, nothing that grants true sight). Only the vision
 * bonus is implemented here; true-sight-vs-invisibles is a runtime-only risk
 * tracked in PLAN2-BUILD-TODO.md.
 */
@registerModifier()
export class modifier_eagle_eye extends BaseModifier {
    CheckState(): Partial<Record<ModifierState, boolean>> {
        return {
            [ModifierState.PROVIDES_VISION]: true,
        };
    }

    IsHidden(): boolean {
        return true;
    }

    IsPurgable(): boolean {
        return false;
    }
}
