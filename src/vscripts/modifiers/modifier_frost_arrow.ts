import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/** Jötnar's Warbow proc — dossier: "Passive chance to slow." */
@registerModifier()
export class modifier_frost_arrow extends BaseModifier {
    // The slow magnitude is carried in the STACK COUNT, not a plain field.
    // OnCreated params only exist server-side, so a field set from them reads
    // as 0 on the client and the local player mispredicts their own movement
    // (they keep running at full speed until the server corrects). The usual
    // fix — reading the value off GetAbility() like modifier_burst does — does
    // NOT work here: `lib/arrowHitPipeline.ts` applies this modifier with the
    // ARROW ability as the source (the bow is only the value donor), and
    // `archer_arrow` has no "slow_pct" AbilityValue. Stack count is networked,
    // so it is the one magnitude channel both realms can read.
    OnCreated(params: { slowPct: number; duration?: number }): void {
        if (!IsServer()) return;
        this.SetStackCount(Math.floor(params.slowPct ?? 0));
        if (params.duration) {
            this.SetDuration(params.duration, true);
        }
    }

    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.MOVESPEED_BONUS_PERCENTAGE];
    }

    GetModifierMoveSpeedBonus_Percentage(): number {
        return -this.GetStackCount();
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
