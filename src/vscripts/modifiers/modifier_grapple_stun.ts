import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/** Brief stun applied at the end of a grapple pull so the caster can follow up. */
@registerModifier()
export class modifier_grapple_stun extends BaseModifier {
    IsHidden(): boolean {
        return false;
    }
    IsPurgable(): boolean {
        return true;
    }
    IsStunDebuff(): boolean {
        return true;
    }
    CheckState(): Partial<Record<ModifierState, boolean>> {
        return { [ModifierState.STUNNED]: true };
    }
    GetEffectName(): string {
        return "particles/generic_gameplay/generic_stunned.vpcf";
    }
    GetEffectAttachType(): ParticleAttachment {
        return ParticleAttachment.OVERHEAD_FOLLOW;
    }
}
