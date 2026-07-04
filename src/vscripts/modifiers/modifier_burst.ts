import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/** Burst Gem's "Burst" — dossier: "Active: temporary movement speed." */
@registerModifier()
export class modifier_burst extends BaseModifier {
    OnCreated(): void {
        if (IsServer()) {
            const duration = this.GetAbility()?.GetSpecialValueFor("duration") ?? 0;
            if (duration > 0) this.SetDuration(duration, true);
        }
    }

    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.MOVESPEED_BONUS_PERCENTAGE];
    }

    GetModifierMoveSpeedBonus_Percentage(): number {
        return this.GetAbility()?.GetSpecialValueFor("bonus_speed_pct") ?? 0;
    }

    IsHidden(): boolean {
        return false;
    }

    IsDebuff(): boolean {
        return false;
    }
}
