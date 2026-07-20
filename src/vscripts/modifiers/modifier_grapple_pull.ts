import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import "./modifier_grapple_stun";

/**
 * Shared "grapple pull" — reels the modifier's parent unit all the way to the
 * caster (Pudge-hook style), then briefly stuns it. Used by:
 *  - Shadow's `archer_hook` (W), `archer_grapple_volley` (R), and `item_pull_gem`.
 *
 * 2026-07-08 (R10 retest #2): Carlos — "W and R don't literally hook or bring
 * the character like Pudge does." Two problems fixed here:
 *   1. No chain: the reel was a bare `SetAbsOrigin` lerp with nothing connecting
 *      caster and target, so it read as "nothing happened." Now a Pudge meat-hook
 *      rope particle links the two for the whole reel.
 *   2. Short reel: it stopped after `pull_duration` (~1s * 900u/s), ~300u short
 *      of a max-range hit. Now it reels toward the caster's LIVE position at a
 *      speed high enough (and a duration cap derived from the real distance) to
 *      land the target right next to the caster every time.
 *
 * The pull runs on a plain `StartIntervalThink` tick — the earlier HORIZONTAL
 * Lua motion controller produced ZERO movement on the retail macOS client and
 * can't be observed from the dev box, so it was abandoned. The parent is ROOTED
 * for the duration so it can't walk out mid-reel; `SetAbsOrigin` still moves a
 * rooted unit. `[GRAPPLE]` prints mark the chain so the server log confirms it.
 */
const TICK = 0.03;
const PULL_SPEED = 1200; // units/second — fast enough to fully reel a max-range hit
const ARRIVE_DIST = 100;
const CHAIN_PARTICLE = "particles/units/heroes/hero_pudge/pudge_meathook.vpcf";

@registerModifier()
export class modifier_grapple_pull extends BaseModifier {
    private anchorX = 0;
    private anchorY = 0;
    private anchorZ = 0;
    private endTime = 0;
    private stunDuration = 0;
    private arrived = false;
    private chainPfx: ParticleID | undefined = undefined;

    OnCreated(params: {
        anchorX: number;
        anchorY: number;
        anchorZ: number;
        duration: number;
        stunDuration?: number;
    }): void {
        this.anchorX = params.anchorX;
        this.anchorY = params.anchorY;
        this.anchorZ = params.anchorZ;
        // item_pull_gem applies this modifier without a stunDuration (pull-only,
        // no stun), so the param is nil there. Default to 0 — otherwise the
        // OnDestroy `this.stunDuration > 0` compares nil and crashes the reel
        // mid-tick (qgate: modifier_grapple_pull.lua:131 "compare number with nil").
        this.stunDuration = params.stunDuration ?? 0;
        if (!IsServer()) return;

        const me = this.GetParent();
        const caster = this.GetCaster();

        // Reel long enough to actually reach the caster, regardless of the KV
        // pull_duration: cap = max(KV duration, distance / speed + buffer).
        const anchor = Vector(this.anchorX, this.anchorY, this.anchorZ);
        const dist = ((anchor - me.GetAbsOrigin()) as Vector).Length2D();
        const reelTime = dist / PULL_SPEED + 0.3;
        this.endTime = GameRules.GetGameTime() + Math.max(params.duration, reelTime);

        // Chain rope from caster to target for the whole reel — this is what
        // makes it read as a Pudge hook. Ent-follow control points auto-track.
        if (caster !== undefined) {
            this.chainPfx = ParticleManager.CreateParticle(
                CHAIN_PARTICLE,
                ParticleAttachment.CUSTOMORIGIN,
                caster,
            );
            ParticleManager.SetParticleControlEnt(
                this.chainPfx,
                0,
                caster,
                ParticleAttachment.ABSORIGIN_FOLLOW,
                "attach_hitloc",
                caster.GetAbsOrigin(),
                true,
            );
            ParticleManager.SetParticleControlEnt(
                this.chainPfx,
                1,
                me,
                ParticleAttachment.ABSORIGIN_FOLLOW,
                "attach_hitloc",
                me.GetAbsOrigin(),
                true,
            );
            ParticleManager.SetParticleControl(this.chainPfx, 2, Vector(PULL_SPEED, 0, 0));
        }

        print(
            `[GRAPPLE] reel start on ${me.GetUnitName()} dist=${Math.floor(dist)} dur=${params.duration} stun=${this.stunDuration}`,
        );
        this.StartIntervalThink(TICK);
    }

    OnIntervalThink(): void {
        if (!IsServer()) return;

        const me = this.GetParent();
        const caster = this.GetCaster();
        const now = GameRules.GetGameTime();
        if (now >= this.endTime) {
            this.arrived = true;
            this.Destroy();
            return;
        }

        // Reel toward the caster's LIVE position (falls back to the hit-time
        // anchor if the caster is gone), so it pulls the target right to you.
        const origin = me.GetAbsOrigin();
        const anchor =
            caster !== undefined ? caster.GetAbsOrigin() : Vector(this.anchorX, this.anchorY, this.anchorZ);
        const toAnchor = (anchor - origin) as Vector;
        toAnchor.z = 0;

        if (toAnchor.Length2D() < ARRIVE_DIST) {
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
        if (this.chainPfx !== undefined) {
            ParticleManager.DestroyParticle(this.chainPfx, false);
            ParticleManager.ReleaseParticleIndex(this.chainPfx);
            this.chainPfx = undefined;
        }
        // OnDestroy also runs when the parent DIES mid-reel (a hooked archer can
        // be finished off by someone else while being pulled). FindClearSpaceForUnit
        // and AddNewModifier on a dead/removed entity are the classic
        // "attempt to index a nil value" script errors, so gate on liveness.
        const me = this.GetParent();
        if (me === undefined || me.IsNull() || !me.IsAlive()) return;
        FindClearSpaceForUnit(me, me.GetAbsOrigin(), true);
        if (this.arrived && this.stunDuration > 0) {
            me.AddNewModifier(this.GetCaster(), this.GetAbility(), "modifier_grapple_stun", {
                duration: this.stunDuration,
            });
        }
    }

    // TRUE deliberately: the reel is a positional effect on a living unit. If
    // the target dies mid-pull there is nothing left to reel or stun, and the
    // modifier surviving onto the respawned hero would re-root it (CheckState
    // ROOTED) at its fountain. Declared explicitly so the engine default is
    // never in question.
    RemoveOnDeath(): boolean {
        return true;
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
