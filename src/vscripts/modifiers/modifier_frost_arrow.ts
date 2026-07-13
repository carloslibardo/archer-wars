import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/** Jötnar's Warbow proc — dossier: "Passive chance to slow." */
@registerModifier()
export class modifier_frost_arrow extends BaseModifier {
    private slowPct = 0;

    OnCreated(params: { slowPct: number; duration?: number }): void {
        this.slowPct = params.slowPct ?? 0;
        if (IsServer() && params.duration) {
            this.SetDuration(params.duration, true);
        }
    }

    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.MOVESPEED_BONUS_PERCENTAGE];
    }

    GetModifierMoveSpeedBonus_Percentage(): number {
        return -this.slowPct;
    }

    // Visible cold cloud on the slowed enemy — the "ice bow" tell that was
    // missing (2026-07-08 R10: Carlos "never triggers a cold effect arrow").
    // Spec 004 SC-002 verify-only: paths mirrored in lib/elementalVisuals
    // VICTIM_FX.frost; dense-frame review arbitrates whether these suffice.
    GetEffectName(): string {
        return "particles/generic_gameplay/generic_slowed_cold.vpcf";
    }

    GetEffectAttachType(): ParticleAttachment {
        return ParticleAttachment.ABSORIGIN_FOLLOW;
    }

    GetStatusEffectName(): string {
        return "particles/status_fx/status_effect_frost.vpcf";
    }

    IsHidden(): boolean {
        return false;
    }

    IsDebuff(): boolean {
        return true;
    }

    IsPurgable(): boolean {
        return true;
    }
}
