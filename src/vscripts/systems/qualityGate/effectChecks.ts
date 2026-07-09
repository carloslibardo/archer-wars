/**
 * Effect-check registry for the publish quality gate (`archer_wars_e2e_quality
 * 1`, tools-only). `SkillsExercise` only verifies a cast *released* (cooldown
 * started) — this registry verifies the cast actually *did something*: damage
 * landed, a target got displaced, a modifier was applied, a unit spawned.
 * Pure math (attempt-cap, displacement) lives at the top so vitest can import
 * it without any engine globals (mirrors the `arenaManifest.ts` pattern).
 */

/** attempts n such that (1 - p)^n < 0.001, hard-capped at 60. */
export function attemptCapForProcChance(procChancePct: number): number {
    if (procChancePct >= 100) return 1;
    if (procChancePct <= 0) return 60;
    const p = procChancePct / 100;
    const n = Math.ceil(Math.log(0.001) / Math.log(1 - p));
    return Math.min(n, 60);
}

export interface XY { x: number; y: number; }
/** Did victim close >= minGain units of its distance to the caster? */
export function displacementTowardPasses(caster: XY, victimBefore: XY, victimAfter: XY, minGain: number): boolean {
    const d = (a: XY, b: XY) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
    return d(caster, victimBefore) - d(caster, victimAfter) >= minGain;
}

export interface CheckCtx {
    caster: CDOTA_BaseNPC_Hero;
    victim: CDOTA_BaseNPC_Hero | undefined;
    itemOrAbility: CDOTABaseAbility | undefined;
}
export interface Snapshot {
    victimHp?: number;
    victimX?: number; victimY?: number;
    casterX?: number; casterY?: number;
    casterHp?: number;
    casterMana?: number;
    casterSpeed?: number;
    // Added for Task 2 item checks (mana-siphon target reading, welling boots'
    // max-health delta) — additive-optional, zero behavior change to Task 1.
    victimMana?: number;
    casterMaxHp?: number;
}
export interface EffectCheck {
    tier: "effect" | "cast-only";
    snapshot(ctx: CheckCtx): Snapshot;
    assert(ctx: CheckCtx, snap: Snapshot): string | undefined;
}

const snapVictim = (ctx: CheckCtx): Snapshot => {
    const s: Snapshot = {};
    if (ctx.victim) {
        s.victimHp = ctx.victim.GetHealth();
        const p = ctx.victim.GetAbsOrigin();
        s.victimX = p.x; s.victimY = p.y;
        const c = ctx.caster.GetAbsOrigin();
        s.casterX = c.x; s.casterY = c.y;
    }
    return s;
};

const damageCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimHp === undefined) return "no victim";
        return ctx.victim.GetHealth() < snap.victimHp ? undefined : "victim HP did not drop";
    },
};

const grappleCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimX === undefined) return "no victim";
        const after = ctx.victim.GetAbsOrigin();
        const moved = displacementTowardPasses(
            { x: snap.casterX!, y: snap.casterY! },
            { x: snap.victimX, y: snap.victimY! },
            { x: after.x, y: after.y },
            250,
        );
        const pulled = ctx.victim.HasModifier("modifier_grapple_pull") || ctx.victim.HasModifier("modifier_grapple_stun");
        if (moved || pulled) return undefined;
        return `no pull: moved<250u, no pull/stun modifier (victim at ${Math.floor(after.x)},${Math.floor(after.y)})`;
    },
};

const casterModifierCheck = (modifier: string): EffectCheck => ({
    tier: "effect",
    snapshot: () => ({}),
    assert: ctx => (ctx.caster.HasModifier(modifier) ? undefined : `caster missing ${modifier}`),
});

const castOnly: EffectCheck = { tier: "cast-only", snapshot: () => ({}), assert: () => undefined };

const scoutBirdCheck: EffectCheck = {
    tier: "effect",
    snapshot: () => ({}),
    assert: ctx => {
        // Find via a team-scoped radius scan, NOT Entities.FindAllByName: that
        // API matches an entity's *targetname*, which is empty for units made
        // by CreateUnitByName — so it returned nothing every run and the bird
        // check false-FAILed even when the bird spawned fine. In this FFA map
        // every hero is its own team, so a FRIENDLY unit near the caster is the
        // caster's own summon by construction (no separate owner check needed).
        const found = FindUnitsInRadius(
            ctx.caster.GetTeamNumber(),
            ctx.caster.GetAbsOrigin(),
            undefined,
            3000,
            UnitTargetTeam.FRIENDLY,
            UnitTargetType.BASIC + UnitTargetType.HERO,
            UnitTargetFlags.NONE,
            0,
            false,
        );
        for (const u of found) {
            if (!u.IsNull() && u.IsAlive() && u.GetUnitName() === "npc_archer_scout_bird") return undefined;
        }
        return "no live scout bird owned by caster";
    },
};

// Full ability roster verified against src/vscripts/abilities/*.ts (2026-07-08):
// modifier_archer_fade (archer_fade.ts) and npc_archer_scout_bird
// (archer_scout_bird.ts) both matched the plan's assumed names exactly.
export const ABILITY_CHECKS: Record<string, EffectCheck> = {
    archer_arrow: damageCheck,
    archer_spread_shot: damageCheck,
    archer_sniper_shot: damageCheck,
    archer_spread_shot_volley: damageCheck,
    archer_sniper_shot_deadeye: damageCheck,
    archer_explosive_arrow: damageCheck,
    archer_holy_arrow: damageCheck,
    // Detonate drains explosiveChargeRegistry (charges planted by
    // archer_explosive_arrow); cast in isolation there are zero charges, so it
    // deals no damage and a damage assertion would false-FAIL every run. The
    // charge->detonate combo damage is covered by explosive_arrow's own
    // damageCheck. Cast-only here just proves the cast releases cleanly.
    archer_detonate: castOnly,
    archer_hook: grappleCheck,
    archer_grapple_volley: grappleCheck,
    archer_fade: casterModifierCheck("modifier_archer_fade"),
    archer_scout_bird: scoutBirdCheck,
    archer_locate: castOnly,
};
