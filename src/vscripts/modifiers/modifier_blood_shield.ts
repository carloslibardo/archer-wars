import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/**
 * Sacrificial Gem's "Blood Shield" — dossier: "sacrifice HP for temporary
 * armor". The HP sacrifice happens once at cast time in `item_sacrificial_gem`;
 * this modifier only carries the temporary armor bonus.
 */
@registerModifier()
export class modifier_blood_shield extends BaseModifier {
    OnCreated(): void {
        if (IsServer()) {
            const duration = this.GetAbility()?.GetSpecialValueFor("duration") ?? 0;
            if (duration > 0) this.SetDuration(duration, true);
        }
    }

    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.PHYSICAL_ARMOR_BONUS];
    }

    GetModifierPhysicalArmor_Bonus(): number {
        return this.GetAbility()?.GetSpecialValueFor("bonus_armor") ?? 0;
    }

    IsHidden(): boolean {
        return false;
    }

    IsDebuff(): boolean {
        return false;
    }
}
