import { BaseModifierMotionHorizontal, registerModifier } from "../lib/dota_ts_adapter";
import "./modifier_grapple_stun";

/**
 * Shared horizontal-motion "grapple pull" — moves the modifier's parent unit
 * toward a fixed anchor point over `duration`. Used by:
 *  - Shadow's `archer_hook` (dossier: point-target grapple/pull, a from-scratch
 *    reimplementation of the *behavior* described for the leaked Hook ability —
 *    no assets/code from the original reused, see dossier line 30/138).
 *  - Shadow's ultimate `archer_grapple_volley` (DESIGN-FRESH — dossier flags
 *    Shadow's kit as having no traceable WC3 ultimate ancestor, item 9).
 *  - The `item_pull_gem` active ("pull targeted player toward you").
 *
 * Parametrized entirely through modifier creation params so one motion
 * controller class can serve all three call sites.
 */
@registerModifier()
export class modifier_grapple_pull extends BaseModifierMotionHorizontal {
    private anchorX = 0;
    private anchorY = 0;
    private anchorZ = 0;
    private endTime = 0;
    private stunDuration = 0;
    private arrived = false;

    OnCreated(params: { anchorX: number; anchorY: number; anchorZ: number; duration: number; stunDuration: number }): void {
        this.anchorX = params.anchorX;
        this.anchorY = params.anchorY;
        this.anchorZ = params.anchorZ;
        this.endTime = GameRules.GetGameTime() + params.duration;
        this.stunDuration = params.stunDuration;

        // 2026-07-08 root cause (R9 feedback): this modifier is linked as
        // LuaModifierMotionType.HORIZONTAL, but the engine only calls
        // UpdateHorizontalMotion once ApplyHorizontalMotionController() has
        // been started on this buff. Without it, Hook (W) / Grapple Volley
        // (R) / Pull Gem all played their cast animation and rooted the
        // target (CheckState ROOTED) but never actually pulled anything —
        // "animates but no effect". Start the controller here and self
        // -destroy if the engine refuses it (already has another
        // horizontal/vertical controller active).
        if (!IsServer()) return;
        if (!this.ApplyHorizontalMotionController()) {
            this.Destroy();
        }
    }

    OnDestroy(): void {
        if (!IsServer()) return;
        this.GetParent().RemoveHorizontalMotionController(this);

        if (this.arrived && this.stunDuration > 0) {
            this.GetParent().AddNewModifier(this.GetCaster(), this.GetAbility(), "modifier_grapple_stun", {
                duration: this.stunDuration,
            });
        }
    }

    OnHorizontalMotionInterrupted(): void {
        this.Destroy();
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

    UpdateHorizontalMotion(me: CDOTA_BaseNPC, _interval: number): void {
        if (!IsServer()) return;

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

        if (toAnchor.Length() < 40) {
            this.arrived = true;
            this.Destroy();
            return;
        }

        const dir = toAnchor.Normalized();
        const speed = 900;
        const next = (origin + dir * speed * _interval) as Vector;
        next.z = origin.z;
        me.SetAbsOrigin(next);
    }
}
