import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import { VICTIM_FX } from "../lib/elementalVisuals";

/**
 * Raiju's Longbow proc — dossier: "Passive chance to speed arrow + reduce
 * enemy armor." This modifier only carries the armor-reduction debuff applied
 * to the arrow's victim; the "speed arrow" half (bonus projectile speed on
 * the caster's *next* arrow) is NOT implemented in v1 — see the DESIGN-FRESH
 * note in `lib/arrowHitPipeline.ts` and PLAN2-BUILD-TODO.md.
 */
@registerModifier()
export class modifier_lightning_arrow extends BaseModifier {
    private armorReduction = 0;

    OnCreated(params: { armorReduction: number; duration?: number }): void {
        this.armorReduction = params.armorReduction ?? 0;
        if (IsServer() && params.duration) {
            this.SetDuration(params.duration, true);
        }
    }

    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.PHYSICAL_ARMOR_BONUS];
    }

    GetModifierPhysicalArmorBonus(): number {
        return -this.armorReduction;
    }

    // Visible electric strikes on the shocked victim (spec 004 US2). Engine
    // manages the particle with the modifier lifecycle — no manual cleanup.
    GetEffectName(): string {
        return VICTIM_FX.lightning.effect;
    }

    GetEffectAttachType(): ParticleAttachment {
        return ParticleAttachment.ABSORIGIN_FOLLOW;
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
