import { heroForPlayer } from "../lib/heroResolve";

/**
 * e2e skills exerciser (`archer_wars_e2e_skills 1`, tools-only): drives every
 * class through every ability — and one bot through every active item — one
 * cast at a time, and prints a PASS/FAIL line per cast that the smoke script
 * greps. Purpose: playtests keep finding "ability/item does nothing" faults
 * (2026-07-07: ward NULL-class, cast-windup cancel) that the kill-count smoke
 * can't localize; this produces a per-skill verdict plus a recording where
 * each cast happens alone, so a broken visual is attributable.
 *
 * Verification model: a cast is issued, then checked one step later — the
 * ability must have started its cooldown (or stopped being fully castable,
 * e.g. mana spent / consumed charge). That catches the whole class of "order
 * issued but spell never released" bugs (windup-cancel), not just script
 * errors. Effect-level assertions stay in each ability's unit tests.
 */

export type CastKind = "no_target" | "point" | "unit";

/** Cast style per ability, mirrored from npc_abilities_custom.txt behaviors. */
export const ABILITY_KIND: Record<string, CastKind> = {
    archer_arrow: "point",
    archer_spread_shot: "point",
    archer_sniper_shot: "point",
    archer_spread_shot_volley: "point",
    archer_sniper_shot_deadeye: "point",
    archer_hook: "point",
    archer_explosive_arrow: "point",
    archer_locate: "no_target",
    archer_fade: "no_target",
    archer_scout_bird: "point",
    archer_detonate: "no_target",
    archer_holy_arrow: "point",
    archer_grapple_volley: "point",
};

/** Active shop items, mirrored from npc_items_custom.txt behaviors. */
const ACTIVE_ITEMS: ReadonlyArray<[string, CastKind]> = [
    ["item_archer_ward", "point"],
    ["item_swap_gem", "unit"],
    ["item_sacrificial_gem", "no_target"],
    ["item_burst_gem", "no_target"],
    ["item_pull_gem", "unit"],
    ["item_vision_gem", "no_target"],
];

// Each skill occupies a 2.0s slot in the recording, but its cast is VERIFIED
// only VERIFY_DELAY after the order — short enough that a low-cooldown skill
// (archer_arrow: 1.5s cd) is still visibly on cooldown when checked. The old
// "verify one full 2.0s step later" missed exactly those: a 1.5s cd lapses
// before a 2.0s recheck, falsely reading as "never released". The single timer
// alternates cast→(VERIFY_DELAY)→verify→(CAST_GAP)→cast, summing to 2.0s.
const VERIFY_DELAY = 0.6;
const CAST_GAP = 1.4;
const MAX_RETRIES = 3;

interface Step {
    playerId: PlayerID;
    /** Ability or item internal name. */
    name: string;
    isItem: boolean;
    kind: CastKind;
    retries: number;
}

interface PendingVerify {
    step: Step;
    /** Handle captured at cast time; may be consumed (ward charge) by verify time. */
    ability: CDOTABaseAbility | undefined;
}

export class SkillsExercise {
    private readonly steps: Step[] = [];
    private pending: PendingVerify | undefined;
    private passCount = 0;
    private failCount = 0;
    private readonly failures: string[] = [];

    constructor(private readonly roster: PlayerID[]) {}

    /** Builds the cast queue from each bot's live kit and starts the step timer. */
    public start(): void {
        // Items FIRST, while the match is fresh and the carrier is alive: the
        // item phase used to run last, by which point the carrier had died in
        // the bot fight and every item logged "hero dead/missing". cast() also
        // re-homes each item to a live bot and heals it, so this is belt-and-braces.
        const itemCarrier = this.roster[0];
        if (itemCarrier !== undefined) {
            for (const [name, kind] of ACTIVE_ITEMS) {
                this.steps.push({ playerId: itemCarrier, name, isItem: true, kind, retries: 0 });
            }
        }
        for (const playerId of this.roster) {
            const hero = heroForPlayer(playerId);
            if (!hero || hero.IsNull()) {
                print(`[SKILLS] player ${playerId} has no hero at queue build — skipped`);
                continue;
            }
            // Live kit, not a hardcoded class table: survives kit re-shuffles
            // and covers exactly what the player would see on the HUD.
            for (let slot = 0; slot < 6; slot++) {
                const ability = hero.GetAbilityByIndex(slot);
                if (!ability || ability.IsNull()) continue;
                const name = ability.GetAbilityName();
                const kind = ABILITY_KIND[name];
                if (kind === undefined) continue; // generic_hidden fillers etc.
                this.steps.push({ playerId, name, isItem: false, kind, retries: 0 });
            }
        }
        print(`[SKILLS] exercising ${this.steps.length} casts across ${this.roster.length} bot(s)`);
        Timers.CreateTimer(CAST_GAP, () => this.tick());
    }

    /**
     * One self-rescheduling timer alternates two phases: on a cast tick it pops
     * and casts the next step (recheck scheduled VERIFY_DELAY later); on a verify
     * tick it grades the pending cast then waits CAST_GAP before the next cast.
     * `this.pending` distinguishes the phase.
     */
    private tick(): number | undefined {
        if (this.pending) {
            this.verify(this.pending);
            this.pending = undefined;
            if (this.steps.length === 0) {
                print(`[SKILLS] SUMMARY pass=${this.passCount} fail=${this.failCount}`);
                for (const f of this.failures) print(`[SKILLS] FAILED: ${f}`);
                print("[SKILLS] done");
                return undefined;
            }
            return CAST_GAP;
        }
        const step = this.steps.shift();
        if (!step) {
            print(`[SKILLS] SUMMARY pass=${this.passCount} fail=${this.failCount}`);
            for (const f of this.failures) print(`[SKILLS] FAILED: ${f}`);
            print("[SKILLS] done");
            return undefined;
        }
        this.cast(step);
        // If cast() failed immediately it left no pending — fall straight to the
        // next cast; otherwise recheck the pending cast after the short delay.
        return this.pending ? VERIFY_DELAY : CAST_GAP;
    }

    private cast(step: Step): void {
        // Items follow whichever bot is currently alive — the fixed carrier can
        // die mid-run, and a dead carrier fails every remaining item. Re-home to
        // a live bot and keep it topped up so the item actually gets to cast.
        if (step.isItem) {
            const liveId = this.firstAlivePlayer();
            if (liveId !== undefined) step.playerId = liveId;
        }
        const hero = heroForPlayer(step.playerId);
        if (!hero || hero.IsNull() || !hero.IsAlive()) {
            this.requeue(step, "hero dead/missing");
            return;
        }
        if (step.isItem) hero.SetHealth(hero.GetMaxHealth());
        const ability = step.isItem ? this.ensureItem(hero, step.name) : hero.FindAbilityByName(step.name);
        if (!ability || ability.IsNull()) {
            this.recordFail(step, "ability/item handle missing");
            return;
        }
        // Ultimates and unleveled slots: force-level so the cast is legal.
        if (ability.GetLevel() < 1) ability.SetLevel(1);
        hero.GiveMana(1000);

        const target = this.otherAliveHero(step.playerId);
        // Unit/point casts want a real victim in range; teleport the caster
        // next to it so cast range never fails the step (tools-only harness).
        if (step.kind !== "no_target" && target) {
            const pos = target.GetAbsOrigin();
            FindClearSpaceForUnit(hero, GetGroundPosition(Vector(pos.x + 400, pos.y, pos.z), hero), true);
        }
        if (step.kind === "no_target") {
            hero.CastAbilityNoTarget(ability, step.playerId);
        } else if (step.kind === "unit" && target) {
            hero.CastAbilityOnTarget(target, ability, step.playerId);
        } else {
            const at = target ? target.GetAbsOrigin() : (hero.GetAbsOrigin() + RandomVector(400)) as Vector;
            hero.CastAbilityOnPosition(at, ability, step.playerId);
        }
        this.pending = { step, ability };
    }

    /** Next step verifies the previous cast actually released. */
    private verify(pending: PendingVerify): void {
        const { step, ability } = pending;
        // Consumed handle (ward charge spent, item destroyed) = the cast went out.
        if (!ability || ability.IsNull()) {
            this.recordPass(step, "consumed");
            return;
        }
        const cooldown = ability.GetCooldownTimeRemaining();
        if (cooldown > 0.01) {
            this.recordPass(step, `cd=${Math.floor(cooldown * 10) / 10}`);
        } else if (!ability.IsFullyCastable()) {
            this.recordPass(step, "not-fully-castable (spent)");
        } else if (step.retries < MAX_RETRIES) {
            // Cast may have been swallowed by a death/stun mid-windup — retry
            // before declaring the skill broken.
            this.requeue(step, "no cooldown after cast");
        } else {
            this.recordFail(step, "cast never released (no cooldown, still castable)");
        }
    }

    /** Grants the item right before its step so inventory never overflows. */
    private ensureItem(hero: CDOTA_BaseNPC_Hero, name: string): CDOTABaseAbility | undefined {
        const existing = hero.FindItemInInventory(name);
        if (existing && !existing.IsNull()) return existing;
        return hero.AddItemByName(name);
    }

    private firstAlivePlayer(): PlayerID | undefined {
        for (const playerId of this.roster) {
            const hero = heroForPlayer(playerId);
            if (hero && !hero.IsNull() && hero.IsAlive()) return playerId;
        }
        return undefined;
    }

    private otherAliveHero(selfId: PlayerID): CDOTA_BaseNPC_Hero | undefined {
        for (const playerId of this.roster) {
            if (playerId === selfId) continue;
            const hero = heroForPlayer(playerId);
            if (hero && !hero.IsNull() && hero.IsAlive()) return hero;
        }
        return undefined;
    }

    private requeue(step: Step, reason: string): void {
        step.retries++;
        if (step.retries > MAX_RETRIES) {
            this.recordFail(step, `gave up after ${MAX_RETRIES} retries (${reason})`);
            return;
        }
        print(`[SKILLS] retry p${step.playerId} ${step.name}: ${reason}`);
        this.steps.push(step);
    }

    private recordPass(step: Step, detail: string): void {
        this.passCount++;
        print(`[SKILLS] PASS p${step.playerId} ${this.classOf(step.playerId)} ${step.name} (${detail})`);
    }

    private recordFail(step: Step, reason: string): void {
        this.failCount++;
        const line = `p${step.playerId} ${this.classOf(step.playerId)} ${step.name}: ${reason}`;
        this.failures.push(line);
        print(`[SKILLS] FAIL ${line}`);
    }

    private classOf(playerId: PlayerID): string {
        const hero = heroForPlayer(playerId);
        return hero && !hero.IsNull() ? hero.GetUnitName() : "?";
    }
}
