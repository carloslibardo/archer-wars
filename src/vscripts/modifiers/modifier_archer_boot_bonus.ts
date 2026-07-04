import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/**
 * Shared intrinsic stat-bonus modifier for the boots line (Elven Boots,
 * Welling Boots, Enchanted Boots — dossier: "+ movement speed (component)" /
 * "+ move speed, + health" / "+ move speed (rare tier)").
 *
 * One modifier class serves all three items: `GetAbility()` resolves to
 * whichever item instance applied it, so each item's own KV `bonus_speed`
 * (and, for Welling Boots, `bonus_health`) special values are read independently.
 */
@registerModifier()
export class modifier_archer_boot_bonus extends BaseModifier {
    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.MOVESPEED_BONUS_CONSTANT, ModifierFunction.HEALTH_BONUS];
    }

    GetModifierMoveSpeedBonus_Constant(): number {
        return this.GetAbility()?.GetSpecialValueFor("bonus_speed") ?? 0;
    }

    GetModifierHealth_Bonus(): number {
        return this.GetAbility()?.GetSpecialValueFor("bonus_health") ?? 0;
    }

    IsHidden(): boolean {
        return true;
    }

    IsPurgable(): boolean {
        return false;
    }
}
