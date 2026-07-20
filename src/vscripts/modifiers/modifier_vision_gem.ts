import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/**
 * Vision Gem's "Improved Sight" buff — dossier: "Active: extends day/night
 * vision." Replaces the item's old absolute save/restore
 * (`SetDayTimeVisionRange(original + bonus)` + a revert timer): that snapshot
 * was captured at cast time and blindly re-applied later, so a second cast
 * before the first timer fired restored the ALREADY-BUFFED value permanently,
 * and a death/respawn or any other vision change in between was clobbered.
 * As a duration modifier the bonus is additive, refreshes cleanly on re-cast,
 * and unwinds itself with no timer bookkeeping.
 *
 * Values are read off the owning item (`GetAbility()`), the same networked
 * source `modifier_burst` uses, so client and server agree.
 */
@registerModifier()
export class modifier_vision_gem extends BaseModifier {
    OnCreated(): void {
        if (IsServer()) {
            const duration = this.GetAbility()?.GetSpecialValueFor("duration") ?? 0;
            if (duration > 0) this.SetDuration(duration, true);
        }
    }

    DeclareFunctions(): ModifierFunction[] {
        return [ModifierFunction.BONUS_DAY_VISION, ModifierFunction.BONUS_NIGHT_VISION];
    }

    GetBonusDayVision(): number {
        return this.GetAbility()?.GetSpecialValueFor("vision_bonus") ?? 0;
    }

    GetBonusNightVision(): number {
        return this.GetAbility()?.GetSpecialValueFor("vision_bonus") ?? 0;
    }

    IsHidden(): boolean {
        return false;
    }

    IsDebuff(): boolean {
        return false;
    }

    IsPurgable(): boolean {
        return false;
    }
}
