/**
 * Per-item buy+effect check registry for the publish quality gate — the item
 * half of `effectChecks.ts`'s ability half. Every one of the 19 catalog items
 * in `lib/itemCatalog.ts#SHOP_ITEMS` gets exactly one `ITEM_CHECKS` entry;
 * `missingCoverage()` drives the gate's coverage-FAIL when a catalog item has
 * none. All effect assertions here were verified against the actual item/
 * modifier source (`items/item_*.ts`, `modifiers/modifier_*.ts`,
 * `lib/arrowHitPipeline.ts`) on 2026-07-08 — see the per-item comments below
 * for the exact unit/modifier names confirmed.
 *
 * `kind` tells the Task 3 orchestrator how to drive the buy+effect step:
 *   - "active"  — cast once, assert once (mirrors `EffectCheck` directly).
 *   - "stat"    — grant-time delta (no cast needed, item presence is enough).
 *   - "proc"    — probabilistic on-hit effect; orchestrator loops up to
 *                 `attemptCapForProcChance(value)` arrow casts, first
 *                 passing `check.assert` wins.
 *   - "counter" — deterministic "every Nth hit" effect; orchestrator fires
 *                 exactly `value` arrow casts, first passing `check.assert`
 *                 wins (only the Nth attempt is expected to pass).
 *   - "sampled" — same probabilistic retry loop as "proc" but for effects
 *                 with no dedicated target modifier to check (mana steal,
 *                 crit damage) — `check.assert` inspects HP/mana deltas
 *                 instead of `HasModifier`.
 *
 * `attemptsFrom` names the KV field (via `GetSpecialValueFor`) the
 * orchestrator reads to compute the loop bound — NOT hardcoded to the
 * literal "proc_chance" string, because several items key their tunable
 * under a different name (`crit_chance`, `steal_chance`, `hits_needed`).
 * DEVIATION from the plan's pinned `attemptsFrom?: "proc_chance" | number`
 * type: widened to `string | number` for this reason (see itemChecks task
 * report). For "counter" items the field is used as a direct attempt count,
 * not run through `attemptCapForProcChance`.
 */

import { SHOP_ITEMS } from "../../lib/itemCatalog";
import { ELEMENTAL_BOW_ITEM } from "../../lib/elementalBow";
import { ABILITY_CHECKS, type CheckCtx, type EffectCheck, type Snapshot } from "./effectChecks";

export interface ItemCheck {
    kind: "active" | "proc" | "stat" | "counter" | "sampled";
    check: EffectCheck;
    /** Target modifier name for "proc"/"counter" kinds that apply one. */
    procModifier?: string;
    /** KV field (via GetSpecialValueFor) the orchestrator reads for the attempt/loop bound, or a fixed count. */
    attemptsFrom?: string | number;
}

const snapVictim = (ctx: CheckCtx): Snapshot => {
    const s: Snapshot = {};
    if (ctx.victim) {
        s.victimHp = ctx.victim.GetHealth();
    }
    return s;
};

const dist = (ax: number, ay: number, bx: number, by: number): number => Math.sqrt((ax - bx) ** 2 + (ay - by) ** 2);

// ---------------------------------------------------------------------------
// item_archer_ward — verified item_archer_ward.ts (2026-07-08): spawns
// "npc_archer_ward" (NOT the scout-bird unit — that overhaul landed 2026-07-07
// to fix a real bug where the ward used the wrong model/unit). Ward is
// AddNewModifier'd "modifier_invisible", so presence (not HasModifier) is the
// only externally-visible signal.
// ---------------------------------------------------------------------------
const wardCheck: EffectCheck = {
    tier: "effect",
    snapshot: () => ({}),
    assert: ctx => {
        // Team-scoped radius scan, NOT Entities.FindAllByName — see scoutBirdCheck
        // in effectChecks.ts: FindAllByName matches targetname (empty for
        // CreateUnitByName summons) and found nothing. FFA teams => a FRIENDLY
        // unit near the caster is the caster's own ward.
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
            if (!u.IsNull() && u.IsAlive() && u.GetUnitName() === "npc_archer_ward") return undefined;
        }
        return "no live ward owned by caster";
    },
};

// ---------------------------------------------------------------------------
// item_swap_gem — verified item_swap_gem.ts: no modifier, direct
// SetAbsOrigin swap of caster <-> target. Assert both ended up near the
// other's pre-cast position.
// ---------------------------------------------------------------------------
const swapGemCheck: EffectCheck = {
    tier: "effect",
    snapshot: ctx => {
        const s: Snapshot = {};
        const c = ctx.caster.GetAbsOrigin();
        s.casterX = c.x; s.casterY = c.y;
        if (ctx.victim) {
            const v = ctx.victim.GetAbsOrigin();
            s.victimX = v.x; s.victimY = v.y;
        }
        return s;
    },
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.casterX === undefined || snap.victimX === undefined) return "no victim";
        const casterAfter = ctx.caster.GetAbsOrigin();
        const victimAfter = ctx.victim.GetAbsOrigin();
        const casterAtVictimOld = dist(casterAfter.x, casterAfter.y, snap.victimX, snap.victimY!) < 300;
        const victimAtCasterOld = dist(victimAfter.x, victimAfter.y, snap.casterX, snap.casterY!) < 300;
        if (casterAtVictimOld && victimAtCasterOld) return undefined;
        return `positions not swapped (caster@victimOld=${casterAtVictimOld}, victim@casterOld=${victimAtCasterOld})`;
    },
};

// ---------------------------------------------------------------------------
// item_sacrificial_gem — verified item_sacrificial_gem.ts: HP paid up-front,
// then AddNewModifier "modifier_blood_shield" for the armor duration (the
// dossier's "Blood Shield"). Assert both halves.
// ---------------------------------------------------------------------------
const sacrificialGemCheck: EffectCheck = {
    tier: "effect",
    snapshot: ctx => ({ casterHp: ctx.caster.GetHealth() }),
    assert: (ctx, snap) => {
        if (snap.casterHp === undefined) return "no caster HP snapshot";
        if (ctx.caster.GetHealth() >= snap.casterHp) return "caster HP did not drop";
        return ctx.caster.HasModifier("modifier_blood_shield") ? undefined : "caster missing modifier_blood_shield";
    },
};

// ---------------------------------------------------------------------------
// item_burst_gem — verified item_burst_gem.ts: AddNewModifier "modifier_burst".
// Movement-speed delta (rather than a bare HasModifier check) also catches a
// KV-wiring bug where the modifier applies but grants zero speed.
// ---------------------------------------------------------------------------
const burstGemCheck: EffectCheck = {
    tier: "effect",
    snapshot: ctx => ({ casterSpeed: ctx.caster.GetIdealSpeed() }),
    assert: (ctx, snap) => {
        if (snap.casterSpeed === undefined) return "no speed snapshot";
        return ctx.caster.GetIdealSpeed() > snap.casterSpeed ? undefined : "no movement speed increase";
    },
};

// ---------------------------------------------------------------------------
// item_pull_gem — verified item_pull_gem.ts: applies the SAME
// "modifier_grapple_pull" motion controller as Shadow's archer_hook, anchored
// on the caster. Reuses Task 1's grappleCheck via ABILITY_CHECKS["archer_hook"]
// (grappleCheck itself isn't individually exported from effectChecks.ts).
// ---------------------------------------------------------------------------
const pullGemCheck: EffectCheck = ABILITY_CHECKS["archer_hook"];

// ---------------------------------------------------------------------------
// item_vision_gem — verified item_vision_gem.ts: pure vision-range setters +
// a revert timer, no modifier, no measurable-server-side gameplay hook.
// Cast-only tier per plan.
// ---------------------------------------------------------------------------
const castOnlyCheck: EffectCheck = { tier: "cast-only", snapshot: () => ({}), assert: () => undefined };

// ---------------------------------------------------------------------------
// item_reinforced_bow — verified item_reinforced_bow.ts (behaviourless
// item_lua) + lib/arrowHitPipeline.ts:96 (`damage += bonus_damage`, flat, no
// proc roll). Base arrow damage is read off the caster's own archer_arrow
// ability (`GetSpecialValueFor("damage")`) so the assertion is a genuine
// base+bonus threshold, not just "some damage happened".
//
// kind is "counter" with attemptsFrom:1 (NOT "stat", the plan's original
// filing — a bug caught in review 2026-07-08): the flat damage bonus only
// shows up on a fired arrow, but "stat" items skip firing entirely
// (QualityGate.dispatchStatItemEffect grades a victimless snapshot for
// caster-only deltas like boots' movement speed). reinforcedBowCheck below
// needs a live victim and an actual arrow hit, so it MUST run through the
// same arrow-firing loop dispatch as proc/counter/sampled items — a fixed
// 1-attempt "counter" is the correct fit (the bonus is deterministic, not
// probabilistic, so it should land on the very first — and only — arrow).
// ---------------------------------------------------------------------------
const reinforcedBowCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimHp === undefined) return "no victim";
        const item = ctx.itemOrAbility;
        if (!item) return "no item context";
        const bonus = item.GetSpecialValueFor("bonus_damage");
        const arrow = ctx.caster.FindAbilityByName("archer_arrow");
        const base = arrow ? arrow.GetSpecialValueFor("damage") : 0;
        const drop = snap.victimHp - ctx.victim.GetHealth();
        const threshold = (base + bonus) * 0.9;
        return drop >= threshold
            ? undefined
            : `drop ${Math.floor(drop)} < expected ${Math.floor(threshold)} (base ${base} + bonus ${bonus})`;
    },
};

// ---------------------------------------------------------------------------
// item_lifesteal_mask — verified item_lifesteal_mask.ts (behaviourless) +
// arrowHitPipeline.ts:120-124: UNCONDITIONAL heal on every hit (no proc roll
// at all, despite the plan filing it under "sampled"). Snapshot drops the
// caster to 50% HP first so the heal is visible above the health bar's
// no-overheal ceiling; kept as "sampled"/fixed-3-attempts per the plan since
// a single miss (e.g. arrow whiffs the moving target) shouldn't hard-FAIL.
// ---------------------------------------------------------------------------
const lifestealMaskCheck: EffectCheck = {
    tier: "effect",
    snapshot: ctx => {
        ctx.caster.SetHealth(Math.floor(ctx.caster.GetMaxHealth() * 0.5));
        return { casterHp: ctx.caster.GetHealth() };
    },
    assert: (ctx, snap) => {
        if (snap.casterHp === undefined) return "no caster HP snapshot";
        return ctx.caster.GetHealth() > snap.casterHp ? undefined : "caster HP did not rise from lifesteal";
    },
};

// ---------------------------------------------------------------------------
// item_marksmans_luck — verified item_marksmans_luck{,_2,_3}.ts (all
// behaviourless) + arrowHitPipeline.ts:100-109: `crit_chance` /
// `crit_multiplier` KV keys (NOT "proc_chance" — see attemptsFrom widening
// note at top of file), highest-owned-tier-wins, plain damage multiply (no
// modifier applied). Only the base "item_marksmans_luck" catalog key is
// registered — tiers 2/3 are upgrade purchases of the SAME catalog row, not
// separate SHOP_ITEMS entries, so they're intentionally absent from
// ITEM_CHECKS (adding them would fail the "real catalog item" test).
// A true entity_hurt-listener-based exact-damage assertion (as the plan
// suggests) needs orchestrator-level plumbing not in scope for this
// registry; this threshold-based approximation is a documented, cheaper
// stand-in with the same false-negative-tolerant retry loop.
// ---------------------------------------------------------------------------
const marksmansLuckCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimHp === undefined) return "no victim";
        const item = ctx.itemOrAbility;
        if (!item) return "no item context";
        const arrow = ctx.caster.FindAbilityByName("archer_arrow");
        const base = arrow ? arrow.GetSpecialValueFor("damage") : 0;
        const critMult = item.GetSpecialValueFor("crit_multiplier");
        const drop = snap.victimHp - ctx.victim.GetHealth();
        const threshold = base * critMult * 0.9;
        return drop >= threshold
            ? undefined
            : `no crit this attempt (drop ${Math.floor(drop)} < ${Math.floor(threshold)})`;
    },
};

// ---------------------------------------------------------------------------
// item_dual_arrows — verified item_dual_arrows.ts + modifier_item_dual_arrows
// (intrinsic, cosmetic-only buff icon) + arrowHitPipeline.ts:192-205:
// `hits_needed` / `followup_damage_pct`, tracked by a module-private
// HitCounterTracker in arrowHitPipeline.ts (not exported), so this check
// can't peek at the counter directly — it instead recognizes the Nth hit by
// its combined (base + follow-up) damage signature. Orchestrator fires
// exactly `hits_needed` casts (attemptsFrom, used as a direct count for
// "counter" kind, NOT run through attemptCapForProcChance); only the last is
// expected to pass.
// ---------------------------------------------------------------------------
const dualArrowsCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimHp === undefined) return "no victim";
        const item = ctx.itemOrAbility;
        if (!item) return "no item context";
        const arrow = ctx.caster.FindAbilityByName("archer_arrow");
        const base = arrow ? arrow.GetSpecialValueFor("damage") : 0;
        const followupPct = item.GetSpecialValueFor("followup_damage_pct");
        const drop = snap.victimHp - ctx.victim.GetHealth();
        const threshold = base * (1 + followupPct / 100) * 0.9;
        return drop >= threshold
            ? undefined
            : `no follow-up arrow this attempt (drop ${Math.floor(drop)} < ${Math.floor(threshold)})`;
    },
};

// ---------------------------------------------------------------------------
// item_mana_siphon — verified item_mana_siphon.ts (behaviourless) +
// arrowHitPipeline.ts:126-135: `steal_chance` / `mana_stolen` KV keys (NOT
// "proc_chance"). Needs the target's mana reading, which Task 1's Snapshot
// didn't carry — added `victimMana` there (additive/optional, see deviation
// note at top of effectChecks.ts's Snapshot interface).
// ---------------------------------------------------------------------------
const manaSiphonCheck: EffectCheck = {
    tier: "effect",
    snapshot: ctx => {
        const s: Snapshot = {};
        if (ctx.victim) s.victimMana = ctx.victim.GetMana();
        return s;
    },
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimMana === undefined) return "no victim";
        return ctx.victim.GetMana() < snap.victimMana ? undefined : "victim mana did not drop";
    },
};

// ---------------------------------------------------------------------------
// item_astral_compass — verified item_astral_compass.ts (behaviourless) +
// arrowHitPipeline.ts:176-190: `hits_needed` / `star_damage` /
// `mana_restored`, its own independent HitCounterTracker instance (separate
// from Dual Arrows'). Caster mana rise is the cheapest reliable signal (star
// damage alone can't be isolated from the arrow's own base damage without
// the same entity_hurt-listener infra flagged for marksman's luck).
// ---------------------------------------------------------------------------
const astralCompassCheck: EffectCheck = {
    tier: "effect",
    // Drop the caster to half mana FIRST: the orchestrator tops mana to full
    // before each proc attempt (so the arrow can be cast), which would leave no
    // headroom for the star's mana-restore to visibly RISE. Half mana keeps
    // enough to fire arrows while leaving room to observe the restore.
    snapshot: ctx => {
        ctx.caster.SetMana(Math.floor(ctx.caster.GetMaxMana() * 0.5));
        return { casterMana: ctx.caster.GetMana() };
    },
    assert: (ctx, snap) => {
        if (snap.casterMana === undefined) return "no caster mana snapshot";
        return ctx.caster.GetMana() > snap.casterMana ? undefined : "no star triggered (caster mana did not rise)";
    },
};

// ---------------------------------------------------------------------------
// Boots family — verified item_elven_boots.ts / item_welling_boots.ts /
// item_enchanted_boots.ts: all three share ONE intrinsic
// "modifier_archer_boot_bonus" (modifiers/modifier_archer_boot_bonus.ts),
// which reads `bonus_speed` (all three) and `bonus_health` (Welling only,
// dossier: "+ move speed, + health") off whichever item instance applied it.
// A GetIdealSpeed()/GetMaxHealth() delta (rather than bare HasModifier) also
// catches a KV-wiring bug where the shared modifier applies but a specific
// item's bonus value is misconfigured/zero.
// ---------------------------------------------------------------------------
const bootsSpeedCheck: EffectCheck = {
    tier: "effect",
    snapshot: ctx => ({ casterSpeed: ctx.caster.GetIdealSpeed() }),
    assert: (ctx, snap) => {
        if (snap.casterSpeed === undefined) return "no speed snapshot";
        return ctx.caster.GetIdealSpeed() > snap.casterSpeed ? undefined : "no movement speed increase";
    },
};

const wellingBootsCheck: EffectCheck = {
    tier: "effect",
    snapshot: ctx => ({ casterSpeed: ctx.caster.GetIdealSpeed(), casterMaxHp: ctx.caster.GetMaxHealth() }),
    assert: (ctx, snap) => {
        if (snap.casterSpeed === undefined || snap.casterMaxHp === undefined) return "no snapshot";
        if (ctx.caster.GetIdealSpeed() <= snap.casterSpeed) return "no movement speed increase";
        if (ctx.caster.GetMaxHealth() <= snap.casterMaxHp) return "no max-health increase";
        return undefined;
    },
};

// ---------------------------------------------------------------------------
// item_eagle_eye — verified item_eagle_eye.ts + modifier_eagle_eye.ts:
// intrinsic modifier granting ModifierState.PROVIDES_VISION (IsHidden true).
// The true-sight-vs-invisibles half is NOT scriptable in this engine version
// per modifier_eagle_eye.ts's own doc comment (no such ModifierState exists),
// so `CanEntityBeSeenByMyTeam`-style assertion is impossible either way —
// but the intrinsic modifier itself IS cheaply, directly checkable, which is
// a strictly better assertion than the plan's cast-only fallback (still
// documented here since it's a deviation from the plan's suggested tier).
// ---------------------------------------------------------------------------
const eagleEyeCheck: EffectCheck = {
    tier: "effect",
    snapshot: () => ({}),
    assert: ctx => (ctx.caster.HasModifier("modifier_eagle_eye") ? undefined : "caster missing modifier_eagle_eye"),
};

// ---------------------------------------------------------------------------
// Elemental bows — verified lib/arrowHitPipeline.ts:153-174 against the
// plan's pinned modifier names: item_phoenix_shortbow -> modifier_burning_arrow,
// item_jotnar_warbow -> modifier_frost_arrow, item_raiju_longbow ->
// modifier_lightning_arrow. All three matched exactly, no renames needed.
// ---------------------------------------------------------------------------
const bowProcCheck = (procModifier: string): EffectCheck => ({
    tier: "effect",
    snapshot: () => ({}),
    assert: ctx => (ctx.victim?.HasModifier(procModifier) ? undefined : `no ${procModifier}`),
});

// Jötnar's Warbow gets its own check (not the generic bowProcCheck) because
// arrowHitPipeline.ts:52-61 ALSO deals bonus `frost_damage` on proc — the
// "live bug" the plan flags (reported: frost slow applies but the bite
// damage doesn't land). Asserting the HP drop in addition to the modifier
// is what actually catches that regression.
const jotnarWarbowCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimHp === undefined) return "no victim";
        if (!ctx.victim.HasModifier("modifier_frost_arrow")) return "no modifier_frost_arrow (proc did not land)";
        const item = ctx.itemOrAbility;
        const frostDamage = item ? item.GetSpecialValueFor("frost_damage") : 0;
        const drop = snap.victimHp - ctx.victim.GetHealth();
        return drop >= frostDamage * 0.9
            ? undefined
            : `frost proc landed but HP drop ${Math.floor(drop)} < expected frost_damage ${frostDamage}`;
    },
};

/**
 * One entry per `SHOP_ITEMS` catalog row (19 total). Recipe pieces
 * (`item_recipe_welling_boots`, `item_recipe_enchanted_boots`) are not
 * catalog rows themselves — `resolvePurchasedShopItem` resolves them back to
 * their final item — so they need no separate buy-path entry here; their
 * effect is covered via the final item's row.
 */
export const ITEM_CHECKS: Record<string, ItemCheck> = {
    item_archer_ward: { kind: "active", check: wardCheck },
    item_swap_gem: { kind: "active", check: swapGemCheck },
    item_sacrificial_gem: { kind: "active", check: sacrificialGemCheck },
    item_burst_gem: { kind: "active", check: burstGemCheck },
    item_pull_gem: { kind: "active", check: pullGemCheck },
    item_vision_gem: { kind: "active", check: castOnlyCheck },
    // attemptsFrom 4 (not 1): the flat bonus is deterministic and lands on the
    // FIRST arrow that connects — but a single fired arrow can whiff a bot that
    // strafes during the 1.3s travel window, which would false-FAIL a 1-attempt
    // cap. 4 arrows gives whiff headroom; the very first hit still passes.
    item_reinforced_bow: { kind: "counter", check: reinforcedBowCheck, attemptsFrom: 4 },
    item_lifesteal_mask: { kind: "sampled", check: lifestealMaskCheck, attemptsFrom: 3 },
    item_marksmans_luck: { kind: "sampled", check: marksmansLuckCheck, attemptsFrom: "crit_chance" },
    item_dual_arrows: { kind: "counter", check: dualArrowsCheck, attemptsFrom: "hits_needed" },
    item_mana_siphon: { kind: "sampled", check: manaSiphonCheck, attemptsFrom: "steal_chance" },
    item_astral_compass: { kind: "counter", check: astralCompassCheck, attemptsFrom: "hits_needed" },
    item_elven_boots: { kind: "stat", check: bootsSpeedCheck },
    item_eagle_eye: { kind: "stat", check: eagleEyeCheck },
    item_welling_boots: { kind: "stat", check: wellingBootsCheck },
    item_enchanted_boots: { kind: "stat", check: bootsSpeedCheck },
    item_phoenix_shortbow: {
        kind: "proc",
        check: bowProcCheck("modifier_burning_arrow"),
        procModifier: "modifier_burning_arrow",
        attemptsFrom: "proc_chance",
    },
    item_jotnar_warbow: {
        kind: "proc",
        check: jotnarWarbowCheck,
        procModifier: "modifier_frost_arrow",
        attemptsFrom: "proc_chance",
    },
    item_raiju_longbow: {
        kind: "proc",
        check: bowProcCheck("modifier_lightning_arrow"),
        procModifier: "modifier_lightning_arrow",
        attemptsFrom: "proc_chance",
    },
};

/**
 * Synthetic (non-catalog) coverage entry: after all 3 elemental bows are
 * owned, `systems/shopPurchase.ts#tryMergeElementalBow` fuses them into
 * `item_elemental_bow` (`lib/elementalBow.ts#ELEMENTAL_BOW_ITEM`, confirmed
 * against source — not directly purchasable, so it must stay OUT of
 * `ITEM_CHECKS`/`missingCoverage` or it would fail the "real catalog item"
 * test). Exported separately for the Task 3 orchestrator's merge step.
 */
export const ELEMENTAL_BOW_MERGE_CHECK: ItemCheck = {
    kind: "active",
    check: {
        tier: "effect",
        snapshot: () => ({}),
        assert: ctx =>
            ctx.caster.FindItemInInventory(ELEMENTAL_BOW_ITEM)
                ? undefined
                : `no ${ELEMENTAL_BOW_ITEM} found after owning all 3 component bows`,
    },
};

/** Catalog item internalNames with no `ITEM_CHECKS` entry — drives the gate's coverage-FAIL. */
export function missingCoverage(): string[] {
    return SHOP_ITEMS.map(i => i.internalName).filter(name => !(name in ITEM_CHECKS));
}
