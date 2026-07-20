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
    // Armor shred is carried in the STACK COUNT — see the same note on
    // `modifier_frost_arrow`: OnCreated params are server-only, so a plain
    // field reads 0 on the client and the armor number in the victim's HUD
    // never moves. GetAbility() is the ARROW ability here (applied from
    // `lib/arrowHitPipeline.ts`), not the bow, so it has no "armor_reduction"
    // AbilityValue to read; the networked stack count is the portable channel.
    OnCreated(params: { armorReduction: number; duration?: number }): void {
        if (!IsServer()) return;
        this.SetStackCount(Math.floor(params.armorReduction ?? 0));
        if (params.duration) {
            this.SetDuration(params.duration, true);
        }
    }

    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.PHYSICAL_ARMOR_BONUS];
    }

    GetModifierPhysicalArmorBonus(): number {
        return -this.GetStackCount();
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
