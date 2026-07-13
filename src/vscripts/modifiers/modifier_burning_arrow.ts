import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import { VICTIM_FX } from "../lib/elementalVisuals";

/**
 * Phoenix Shortbow proc — dossier: "Passive chance to apply burn DoT."
 * Applied directly to the arrow's victim by `lib/arrowHitPipeline.ts` on a
 * successful chance roll; ticks damage on an interval, matching the
 * `modifier_panic` interval-think pattern already used in this repo.
 */
@registerModifier()
export class modifier_burning_arrow extends BaseModifier {
    OnCreated(params: { duration: number; damagePerTick: number }): void {
        this.damagePerTick = params.damagePerTick ?? 0;
        if (IsServer()) {
            this.StartIntervalThink(1.0);
            if (params.duration) this.SetDuration(params.duration, true);
        }
    }

    private damagePerTick = 0;

    OnIntervalThink(): void {
        if (!IsServer()) return;
        const parent = this.GetParent();
        if (!parent || parent.IsNull() || !parent.IsAlive()) return;

        const caster = this.GetCaster();
        if (!caster) return;

        ApplyDamage({
            victim: parent,
            attacker: caster,
            damage: this.damagePerTick,
            damage_type: DamageTypes.MAGICAL,
            ability: this.GetAbility(),
        });
    }

    // Visible flames on the burning victim for the whole DoT (spec 004 US2 —
    // frame review found the burn state unreadable on camera). Engine attaches
    // and removes the particle with the modifier, so cleanup is automatic.
    GetEffectName(): string {
        return VICTIM_FX.fire.effect;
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
