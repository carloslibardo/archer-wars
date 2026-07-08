import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import "./modifier_grapple_stun";

/**
 * Shared "grapple pull" — drags the modifier's parent unit toward a fixed
 * anchor point over `duration`, then briefly stuns it. Used by:
 *  - Shadow's `archer_hook` (W), `archer_grapple_volley` (R), and `item_pull_gem`.
 *
 * 2026-07-08 (R10 retest): the earlier implementation drove the pull with a
 * HORIZONTAL Lua motion controller (`ApplyHorizontalMotionController` +
 * `UpdateHorizontalMotion`). Despite correct-looking adapter wiring it produced
 * ZERO movement in-engine on the retail macOS client across two rounds
 * ("animates but no effect"). Motion controllers are fragile here and can't be
 * observed from this dev box, so the pull now runs on a plain
 * `StartIntervalThink` tick — reliable, cannot silently fail to tick. The
 * parent is ROOTED for the duration so it can't walk out mid-pull;
 * `SetAbsOrigin` still moves a rooted unit. A `[GRAPPLE]` print marks the start
 * so the server log confirms the chain if anything still misbehaves.
 */
const TICK = 0.03;
const PULL_SPEED = 900; // units/second
const ARRIVE_DIST = 40;

@registerModifier()
export class modifier_grapple_pull extends BaseModifier {
    private anchorX = 0;
    private anchorY = 0;
    private anchorZ = 0;
    private endTime = 0;
    private stunDuration = 0;
    private arrived = false;

    OnCreated(params: {
        anchorX: number;
        anchorY: number;
        anchorZ: number;
        duration: number;
        stunDuration: number;
    }): void {
        this.anchorX = params.anchorX;
        this.anchorY = params.anchorY;
        this.anchorZ = params.anchorZ;
        this.stunDuration = params.stunDuration;
        if (!IsServer()) return;
        this.endTime = GameRules.GetGameTime() + params.duration;
        print(
            `[GRAPPLE] pull start on ${this.GetParent().GetUnitName()} dur=${params.duration} stun=${this.stunDuration}`,
        );
        this.StartIntervalThink(TICK);
    }

    OnIntervalThink(): void {
        if (!IsServer()) return;

        const me = this.GetParent();
        const now = GameRules.GetGameTime();
        if (now >= this.endTime) {
            this.arrived = true;
            this.Destroy();
            return;
        }

        const origin = me.GetAbsOrigin();
        const anchor = Vector(this.anchorX, this.anchorY, this.anchorZ);
        const toAnchor = (anchor - origin) as Vector;
        toAnchor.z = 0;

        if (toAnchor.Length() < ARRIVE_DIST) {
            this.arrived = true;
            this.Destroy();
            return;
        }

        const dir = toAnchor.Normalized();
        const next = (origin + dir * PULL_SPEED * TICK) as Vector;
        next.z = origin.z;
        me.SetAbsOrigin(next);
    }

    OnDestroy(): void {
        if (!IsServer()) return;
        if (this.arrived && this.stunDuration > 0) {
            this.GetParent().AddNewModifier(this.GetCaster(), this.GetAbility(), "modifier_grapple_stun", {
                duration: this.stunDuration,
            });
        }
    }

    IsHidden(): boolean {
        return false;
    }

    IsPurgable(): boolean {
        return true;
    }

    CheckState(): Partial<Record<ModifierState, boolean>> {
        return {
            [ModifierState.ROOTED]: true,
        };
    }
}
