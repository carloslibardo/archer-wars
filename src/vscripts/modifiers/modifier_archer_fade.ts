import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/**
 * Fade — dossier: "0.75s invisibility... allowing her to dodge arrows... will
 * still take damage if revealed with a gem." Shared by all 4 archers via
 * `abilities/archer_fade.ts`.
 *
 * v1 keeps this as plain invisibility (INVISIBLE state); the "still hittable
 * by true sight" nuance is a byproduct of Dota's stock invisibility/true-sight
 * interaction and needs no extra code here.
 */
@registerModifier()
export class modifier_archer_fade extends BaseModifier {
    OnCreated(params: { duration: number }): void {
        if (IsServer() && params?.duration) {
            this.SetDuration(params.duration, true);
        }
    }

    IsHidden(): boolean {
        return false;
    }

    IsDebuff(): boolean {
        return false;
    }

    IsPurgable(): boolean {
        return false;
    }

    CheckState(): Partial<Record<ModifierState, boolean>> {
        return {
            [ModifierState.INVISIBLE]: true,
        };
    }
}
