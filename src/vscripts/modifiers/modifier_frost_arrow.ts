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
