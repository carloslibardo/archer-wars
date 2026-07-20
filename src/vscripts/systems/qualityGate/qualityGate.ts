/**
 * Publish quality-gate orchestrator (`archer_wars_e2e_quality 1`, tools-only).
 * Wires the effect-check registries (Task 1 `effectChecks.ts`, Task 2
 * `itemChecks.ts`) into a single VM-recordable certification run: every
 * class's every kit ability effect-verified (Phase A), every shop item
 * bought through the real shop and effect-verified (Phase B), then a full
 * bot match (Phase C). One console protocol line per verdict, greppable by
 * the VM runner (Task 4):
 *
 *   [QGATE] MARK <phase>/<subject> t=<GameRules.GetGameTime()>
 *   [QGATE] PASS <phase> <subject> (<detail>)
 *   [QGATE] FAIL <phase> <subject> (<detail>)
 *   [QGATE] SUMMARY pass=<n> fail=<n>
 *   [QGATE] done
 *
 * The plan-building half (`GateStep`/`GateKit`/`buildGatePlan`) is kept pure
 * — no engine globals — so vitest can import it directly, mirroring the
 * `effectChecks.ts` / `itemChecks.ts` pure-helper-on-top split. Everything
 * below `buildGatePlan` is engine-facing and clones `SkillsExercise`'s single
 * self-rescheduling timer (cast tick / verify tick alternation, VERIFY_DELAY
 * 0.6 / CAST_GAP 1.4, MAX_RETRIES 3) rather than reusing it directly — the
 * gate additionally needs a `check.assert` pass at verify time, a buy+effect
 * split per item, and a variable-length proc/counter/sampled retry loop that
 * SkillsExercise has no notion of.
 */
import { heroForPlayer } from "../../lib/heroResolve";
import { SHOP_ITEMS } from "../../lib/itemCatalog";
import { ARENA, shopPoints } from "../../lib/arenaManifest";
import { ELEMENTAL_BOW_COMPONENTS, ELEMENTAL_BOW_ITEM } from "../../lib/elementalBow";
import { primeCounterForTest } from "../../lib/arrowHitPipeline";
import { BotEngine } from "../../bots/botEngine";
import { E2E_SMOKE_PROFILE } from "../../bots/difficulty";
import type { ShopPurchase } from "../shopPurchase";
import type { ShopZone } from "../shopZone";
import { ABILITY_CHECKS, attemptCapForProcChance, type CheckCtx, type Snapshot } from "./effectChecks";
import { ELEMENTAL_BOW_MERGE_CHECK, ITEM_CHECKS, type ItemCheck } from "./itemChecks";

// ---------------------------------------------------------------------------
// Pure plan builder — no engine globals, vitest-importable.
// ---------------------------------------------------------------------------

export type GatePhase = "abilities" | "items" | "match";
export type GateStepKind = "cast" | "buy" | "effect" | "merge" | "match";

export interface GateStep {
    phase: GatePhase;
    kind: GateStepKind;
    /** Ability or item internal name, or "match" for the Phase C step. */
    subject: string;
    playerId: PlayerID;
}

export interface GateKit {
    heroName: string;
    playerId: PlayerID;
    abilities: readonly string[];
}

/**
 * Orders Phase A (every kit ability across every seated class) before
 * Phase B (every catalog item's buy step immediately followed by its effect
 * step, plus the synthetic elemental-bow merge step) before Phase C (the
 * single match step). Item steps all share one carrier playerId (`kits[0]`,
 * falling back to player 0 for an empty roster) — `QualityGate` re-homes to
 * whichever bot is actually alive at execution time (same "follow the living
 * bot" rule `SkillsExercise` uses for its item phase), so the carrier here is
 * only a starting hint, not binding.
 */
export function buildGatePlan(kits: readonly GateKit[], itemNames: readonly string[]): GateStep[] {
    const steps: GateStep[] = [];
    for (const kit of kits) {
        for (const ability of kit.abilities) {
            steps.push({ phase: "abilities", kind: "cast", subject: ability, playerId: kit.playerId });
        }
    }
    const carrier = kits[0]?.playerId ?? (0 as PlayerID);
    for (const itemName of itemNames) {
        steps.push({ phase: "items", kind: "buy", subject: itemName, playerId: carrier });
        steps.push({ phase: "items", kind: "effect", subject: itemName, playerId: carrier });
    }
    steps.push({ phase: "items", kind: "merge", subject: ELEMENTAL_BOW_ITEM, playerId: carrier });
    steps.push({ phase: "match", kind: "match", subject: "match", playerId: carrier });
    return steps;
}

/**
 * Pure FIFO-with-retry scheduler that holds the match step OUTSIDE the
 * retryable queue, structurally — generic over T, no engine globals, so
 * vitest can drive it directly.
 *
 * This exists to fix a real bug: a first cut of QualityGate kept the match
 * step as the LAST element of the same array retries were `push()`ed onto.
 * Since `push()` always appends past whatever is already in the array,
 * every retry landed BEHIND the match step in FIFO order — so once match was
 * shifted off (stopping the driving timer, since Phase C manages its own
 * completion), any step still queued behind it vanished with no PASS/FAIL.
 * Counter items (e.g. Dual Arrows, Astral Compass) fail their first 1..N-1
 * attempts BY DESIGN, so they retried and were orphaned on effectively every
 * run — and a genuinely broken proc (e.g. a seeded Jötnar's Warbow frost-bite
 * regression) whose first attempt fails would vanish the same way, silently
 * inflating the SUMMARY's pass count instead of ever reaching a FAIL.
 *
 * `takeMatchStep()` can only ever succeed once `queue` is empty — the match
 * step is never a member of `queue`, so no retry can land behind it, making
 * the "match starts only once every retryable step has terminally resolved"
 * invariant impossible to violate rather than merely convention.
 */
export class GateScheduler<T> {
    constructor(
        private readonly queue: T[],
        private matchStep: T | undefined,
        // Reserved like matchStep: the elemental-bow merge fuses all 3 bows, so
        // it must run only AFTER every bow's proc-test retry has drained —
        // otherwise a bow effect that requeues (proc didn't land yet) lands
        // BEHIND the merge in FIFO order, the merge fuses+consumes that bow, and
        // its requeued effect then finds "item not in inventory" (gate run #6
        // Raiju). Held out of the retryable queue so no retry can precede it.
        private mergeStep: T | undefined = undefined,
    ) {}

    get pendingCount(): number {
        return this.queue.length;
    }

    /** Pops the next retryable step, or undefined once the queue is drained. */
    next(): T | undefined {
        return this.queue.shift();
    }

    /** Re-enqueues a step for another attempt — always into the retryable
     * queue, never behind the reserved merge/match steps. */
    retry(step: T): void {
        this.queue.push(step);
    }

    /** The merge step, but ONLY once every retryable step has resolved. */
    takeMergeStep(): T | undefined {
        if (this.queue.length > 0) return undefined;
        const step = this.mergeStep;
        this.mergeStep = undefined;
        return step;
    }

    /** The match step, but ONLY once every retryable step AND the merge step
     * have resolved — returns undefined (leaving match reserved) otherwise. */
    takeMatchStep(): T | undefined {
        if (this.queue.length > 0 || this.mergeStep !== undefined) return undefined;
        const step = this.matchStep;
        this.matchStep = undefined;
        return step;
    }
}

// ---------------------------------------------------------------------------
// Engine-facing orchestrator.
// ---------------------------------------------------------------------------

type CastKind = "no_target" | "point" | "unit";

// Duplicated (not imported) from e2eBots.ts's private ABILITY_KIND/ACTIVE_ITEMS
// tables: e2eBots.ts must import QualityGate to construct it, so importing
// back from qualityGate.ts would create a require cycle — the exact class of
// bug GameMode.ts's "abilities/variants" import-order comment already warns
// about (a Lua require loop kills the whole addon_game_mode load). Keep these
// two tables in sync with e2eBots.ts by hand if a new ability/active item is
// ever added.
const ABILITY_KIND: Record<string, CastKind> = {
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

const ACTIVE_ITEM_KIND: Record<string, CastKind> = {
    item_archer_ward: "point",
    item_swap_gem: "unit",
    item_sacrificial_gem: "no_target",
    item_burst_gem: "no_target",
    item_pull_gem: "unit",
    item_vision_gem: "no_target",
};

const VERIFY_DELAY = 0.6;
const CAST_GAP = 1.4;
const MAX_RETRIES = 3;
// Global backstop: if the driving tick timer ever dies mid-sweep (e.g. a Lua
// error thrown inside a verify() closure kills the self-rescheduling callback,
// so the chain never re-arms), nothing else would ever print SUMMARY/done and
// the VM runner would poll to its own hard timeout with no verdict. This
// independent one-shot timer force-calls finish() (idempotent) after an
// absolute budget, guaranteeing the [QGATE] SUMMARY + done sentinel always
// prints. Sized well past the worst-case sweep (7 kits + 19 items + retries)
// plus the full MATCH_TIMEOUT_SECONDS Phase C.
const GLOBAL_WATCHDOG_SECONDS = 900;
// Most casts verify at VERIFY_DELAY (0.6s) — but a projectile in flight, a
// delayed-impact AoE, or a hook still reeling hasn't landed its effect by then,
// so those get a per-subject longer verify window (keyed by ability OR active-
// item internal name). Values track the KV travel/impact timings in
// npc_abilities_custom.txt (sniper_shot_deadeye speed 2600/range 3600 ≈ 1.4s
// travel; holy_arrow impact_delay 1.2s; grapple reel ~1s).
const VERIFY_DELAY_OVERRIDE: Record<string, number> = {
    archer_arrow: 1.3,
    archer_spread_shot: 1.2,
    archer_spread_shot_volley: 1.2,
    archer_sniper_shot: 1.4,
    archer_sniper_shot_deadeye: 1.7,
    archer_explosive_arrow: 1.2,
    archer_holy_arrow: 2.0,
    archer_hook: 1.2,
    archer_grapple_volley: 1.2,
    item_pull_gem: 1.2,
};
const verifyDelayFor = (subject: string): number => VERIFY_DELAY_OVERRIDE[subject] ?? VERIFY_DELAY;
// Phase C polls GameRules.State_Get() rather than grepping our own console
// output — the [E2E] WIN/POST_GAME transition is already the real signal
// GameMode.ts's onEntityKilled drives; the VM runner (Task 4) does its own
// independent grep of [QGATE] lines for the recording's chapter markers.
const MATCH_POLL_INTERVAL = 2;
const MATCH_TIMEOUT_SECONDS = 240;
// Phase C passes once the bot match has produced this many kills — proof the
// full spawn->fight->kill->score loop works. Deliberately LOW so we finish()
// (print SUMMARY/done) while the match is still live: driving all the way to a
// real win transitions the game to DOTA_GAMERULES_STATE_POST_GAME, which
// FREEZES the script VM's Timers — the poll that would record the verdict then
// never fires again (gate runs #3/#4 declared a winner but printed no SUMMARY).
const MATCH_KILL_PROOF = 2;
// Distance (units) between caster and victim on the isolated verify pad. Far
// enough that a max-range grapple visibly reels the victim >250u, close enough
// that every skillshot connects within its verify window.
const DUEL_DISTANCE = 500;
// Demo/cinematic mode (`archer_wars_e2e_demo 1`, composes with quality gate):
// locks the recording client's camera onto the acting hero for every staged
// duel and inserts an extra dwell after each step so a screen-capture of the
// run is actually watchable — each class visibly casts each skill and each
// item visibly procs, instead of the camera sitting on the parked spawn ring
// while the sub-second-paced scripted casts fire off-screen (the 2026-07-09
// "video shows 2 idle heroes" report). Zero effect on PASS/FAIL — longer
// waits only give effects MORE time to settle — it just trades wall-clock for
// a human-viewable recording. Off by default; the headless certification run
// leaves it 0.
const DEMO_DWELL_SECONDS = 1.7;
// Which client's rendered camera the screen-capture follows. The VM launches
// the custom game as the host (player 0), so we override player 0's camera
// onto the acting hero even if player 0 also owns a parked roster bot.
const DEMO_CAMERA_PLAYER = 0 as PlayerID;

interface RunStep extends GateStep {
    retries: number;
    /** proc/counter/sampled item effect loop: which attempt this is (1-based). */
    attempt?: number;
}

interface Pending {
    verify(): void;
}

export class QualityGate {
    // Assigned in start() — GateScheduler needs the built plan, which needs
    // the live roster's kits, which aren't available until then.
    private scheduler!: GateScheduler<RunStep>;
    private pending: Pending | undefined;
    private passCount = 0;
    private failCount = 0;
    private finished = false;
    private lastMarkKey: string | undefined;
    /** Which bot currently holds the shop-phase items; re-homed if it dies. */
    private itemCarrier: PlayerID;
    /** kind:"stat" items need a pre-grant snapshot, taken at buy-verify time
     * and consumed one step later by the effect step (see dispatchBuy). */
    private readonly statSnapshots = new Map<string, Snapshot>();
    /** Cinematic recording mode (see DEMO_DWELL_SECONDS). Resolved in start(). */
    private demo = false;
    /** Extra seconds added to every step delay when `demo` — 0 otherwise. */
    private dwell = 0;
    /**
     * The match-phase bot driver, kept so finish() can stop it. BotEngine
     * self-halts at POST_GAME and a second construction retires the first, but
     * the gate finishes BEFORE POST_GAME in the normal path (MATCH_KILL_PROOF)
     * — without this the think timers and the entity_hurt listener would keep
     * running past `[QGATE] done`, relying on those guards rather than on the
     * gate's own teardown.
     */
    private matchEngine: BotEngine | undefined;

    constructor(
        private readonly roster: PlayerID[],
        private readonly shopZone: ShopZone,
        private readonly shopPurchase: ShopPurchase,
    ) {
        this.itemCarrier = roster[0] ?? (0 as PlayerID);
    }

    /** Builds the step queue from each bot's live kit and starts the step timer. */
    public start(): void {
        // Proc-test each elemental bow individually — suppress the shop's
        // auto-fusion until the explicit merge step re-enables it (see
        // ShopPurchase.autoMergeEnabled). Otherwise a bow effect loop's retries
        // interleave with the other bows' buys, all 3 end up owned mid-sweep,
        // and they fuse before their individual proc tests can run.
        this.shopPurchase.autoMergeEnabled = false;
        this.demo = IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_demo") ?? 0) > 0;
        this.dwell = this.demo ? DEMO_DWELL_SECONDS : 0;
        if (this.demo) print("[QGATE] demo/cinematic mode ON — camera follows each cast, dwell added");
        const kits = this.buildKits();
        const plan = buildGatePlan(kits, SHOP_ITEMS.map(i => i.internalName));
        const runSteps: RunStep[] = plan.map(step => ({ ...step, retries: 0 }));
        // Match is pulled OUT of the retryable queue and held separately —
        // see GateScheduler's doc comment for why it can never be a plain
        // queue element here.
        const matchStep = runSteps.find(s => s.phase === "match");
        const mergeStep = runSteps.find(s => s.kind === "merge");
        const abSteps = runSteps.filter(s => s.phase !== "match" && s.kind !== "merge");
        this.scheduler = new GateScheduler<RunStep>(abSteps, matchStep, mergeStep);
        print(`[QGATE] exercising ${abSteps.length} ability/item step(s) + match across ${this.roster.length} bot(s)`);
        // Single self-rescheduling driver. tick() itself decides where the demo
        // dwell goes — ONLY on the post-verify -> next-cast transition, never on
        // the cast -> verify window (padding the verify window let short-lived
        // modifiers — fade 0.75s, frost_arrow 1.5s — expire before grading, the
        // 2026-07-09 84/10 regression). See tick().
        Timers.CreateTimer(CAST_GAP, () => this.tick());
        // Independent global backstop — see GLOBAL_WATCHDOG_SECONDS. Runs even
        // if the tick chain dies, so [QGATE] SUMMARY + done always print and the
        // VM runner never polls to a verdictless timeout.
        Timers.CreateTimer(GLOBAL_WATCHDOG_SECONDS, () => {
            if (!this.finished) {
                print(`[QGATE] global watchdog fired at ${GLOBAL_WATCHDOG_SECONDS}s — forcing finish`);
                this.finish();
            }
            return undefined;
        });
    }

    /** Live kit per seated bot — mirrors SkillsExercise's queue-build exactly. */
    private buildKits(): GateKit[] {
        const kits: GateKit[] = [];
        for (const playerId of this.roster) {
            const hero = heroForPlayer(playerId);
            if (!hero || hero.IsNull()) {
                print(`[QGATE] player ${playerId} has no hero at plan build — skipped`);
                continue;
            }
            const abilities: string[] = [];
            for (let slot = 0; slot < 6; slot++) {
                const ability = hero.GetAbilityByIndex(slot);
                if (!ability || ability.IsNull()) continue;
                const name = ability.GetAbilityName();
                if (ABILITY_KIND[name] === undefined) continue; // generic_hidden fillers etc.
                abilities.push(name);
            }
            kits.push({ heroName: hero.GetUnitName(), playerId, abilities });
        }
        return kits;
    }

    /**
     * One self-rescheduling timer, same shape as SkillsExercise.tick(): on a
     * cast tick it pops and dispatches the next retryable step (a verify is
     * scheduled VERIFY_DELAY later for steps that need one); on a verify
     * tick it grades the pending step then waits CAST_GAP before the next
     * dispatch. Either branch can find the retryable queue empty — that's
     * handed to advance(), which is the ONLY place allowed to surface the
     * match step (via GateScheduler.takeMatchStep(), which itself only ever
     * succeeds once the queue is truly drained).
     */
    private tick(): number | undefined {
        if (this.pending) {
            const pending = this.pending;
            this.pending = undefined;
            pending.verify();
            // Grading done — the effect just verified stays on-camera for the
            // dwell before the next cast (demo only). Padding HERE (not the
            // cast->verify window in dispatch) keeps short modifiers alive at
            // grade time.
            return this.withDwell(this.advance());
        }
        const step = this.scheduler.next();
        if (!step) return this.withDwell(this.advance());
        this.markIfNeeded(step);
        return this.dispatch(step);
    }

    /** Adds the demo dwell to a between-steps delay (no-op when not demo or
     * when the chain is ending). Never applied to a cast->verify delay. */
    private withDwell(delay: number | undefined): number | undefined {
        return delay === undefined ? undefined : delay + this.dwell;
    }

    /** Called whenever there's no retryable step to dispatch right now
     * (queue drained, or just-verified with nothing left). Hands off to the
     * match phase once it's actually reachable; otherwise waits CAST_GAP for
     * whatever a retry may still add to the queue. */
    private advance(): number | undefined {
        const mergeStep = this.scheduler.takeMergeStep();
        if (mergeStep) {
            this.markIfNeeded(mergeStep);
            return this.dispatchMerge(mergeStep);
        }
        const matchStep = this.scheduler.takeMatchStep();
        if (matchStep) {
            this.markIfNeeded(matchStep);
            return this.dispatchMatch(matchStep);
        }
        if (this.scheduler.pendingCount > 0) return CAST_GAP;
        return this.finish(); // defensive — buildGatePlan always appends a match step
    }

    private dispatch(step: RunStep): number | undefined {
        if (step.phase === "abilities") return this.dispatchAbility(step);
        if (step.kind === "buy") return this.dispatchBuy(step);
        if (step.kind === "merge") return this.dispatchMerge(step);
        return this.dispatchItemEffect(step);
    }

    // -- Phase A: abilities --------------------------------------------------

    private dispatchAbility(step: RunStep): number {
        const hero = heroForPlayer(step.playerId);
        if (!hero || hero.IsNull() || !hero.IsAlive()) return this.requeue(step, "hero dead/missing");

        const check = ABILITY_CHECKS[step.subject];
        if (!check) {
            this.recordFail(step, "uncovered ability");
            return CAST_GAP;
        }
        const ability = hero.FindAbilityByName(step.subject);
        if (!ability || ability.IsNull()) {
            this.recordFail(step, "ability handle missing");
            return CAST_GAP;
        }
        if (ability.GetLevel() < 1) ability.SetLevel(1);
        hero.GiveMana(1000);
        hero.SetHealth(hero.GetMaxHealth());

        const target = this.otherAliveHero(step.playerId);
        const kind = ABILITY_KIND[step.subject] ?? "no_target";
        // Isolate the pair so the cast lands on THIS victim, not a clustered bot.
        if (target) this.stageDuel(hero, target);

        const ctx: CheckCtx = { caster: hero, victim: target, itemOrAbility: ability };
        const snap = check.snapshot(ctx);
        this.castByKind(hero, ability, kind, target, step.playerId);

        this.pending = { verify: () => this.verifyAbility(step, ability, check.assert, ctx, snap) };
        return verifyDelayFor(step.subject);
    }

    private verifyAbility(
        step: RunStep,
        ability: CDOTABaseAbility,
        assert: (ctx: CheckCtx, snap: Snapshot) => string | undefined,
        ctx: CheckCtx,
        snap: Snapshot,
    ): void {
        if (!this.castReleased(ability)) {
            this.requeueSync(step, "cast never released (no cooldown, still castable)");
            return;
        }
        const reason = assert(ctx, snap);
        if (reason === undefined) this.recordPass(step, "effect verified");
        else this.recordFail(step, reason);
    }

    // -- Phase B: items --------------------------------------------------------

    private dispatchBuy(step: RunStep): number {
        let hero = heroForPlayer(this.itemCarrier);
        if (!hero || hero.IsNull() || !hero.IsAlive()) {
            const live = this.firstAliveOf(this.roster);
            if (live !== undefined) this.itemCarrier = live;
            hero = heroForPlayer(this.itemCarrier);
        }
        if (!hero || hero.IsNull()) return this.requeue(step, "no live bot to carry items");
        hero.SetHealth(hero.GetMaxHealth());

        const origin = shopPoints()[0];
        const grounded = GetGroundPosition(Vector(origin[0], origin[1], 0), undefined);
        FindClearSpaceForUnit(hero, grounded, true);

        const item = SHOP_ITEMS.find(i => i.internalName === step.subject);
        const cost = item?.cost ?? 0;
        PlayerResource.SetGold(this.itemCarrier, cost, true);

        // Give ShopZone's own 0.25s poll time to register the teleport before
        // the actual buy call — canPurchase() re-checks isPlayerInside() live,
        // and VERIFY_DELAY (0.6s) comfortably clears that poll window.
        this.pending = { verify: () => this.verifyBuy(step, hero!, cost) };
        return VERIFY_DELAY;
    }

    private verifyBuy(step: RunStep, hero: CDOTA_BaseNPC_Hero, cost: number): void {
        const check = ITEM_CHECKS[step.subject];
        if (check?.kind === "stat") {
            this.statSnapshots.set(step.subject, check.check.snapshot({ caster: hero, victim: undefined, itemOrAbility: undefined }));
        }
        const goldBefore = PlayerResource.GetGold(this.itemCarrier);
        this.shopPurchase.onBuyRequest(this.itemCarrier, step.subject);
        const spent = PlayerResource.GetGold(this.itemCarrier) < goldBefore;
        // Fused fallback: buying the 3rd elemental bow immediately triggers
        // shopPurchase.tryMergeElementalBow (fires on every onBuyRequest), which
        // consumes all 3 components into item_elemental_bow — so
        // FindItemInInventory(step.subject) comes back nil for a bow that WAS
        // successfully bought. Accept the fused bow's presence as proof of a
        // successful component buy.
        const owned = this.resolveItemHandle(hero, step.subject);
        if (spent && owned && !owned.IsNull()) {
            this.recordPass(step, `bought (cost ${cost})`);
        } else {
            this.requeueSync(step, `buy failed (spent=${spent}, owned=${owned !== undefined && !owned.IsNull()})`);
        }
    }

    private dispatchItemEffect(step: RunStep): number {
        const check = ITEM_CHECKS[step.subject];
        if (!check) {
            this.recordFail(step, "uncovered item");
            return CAST_GAP;
        }
        const hero = heroForPlayer(this.itemCarrier);
        if (!hero || hero.IsNull() || !hero.IsAlive()) return this.requeue(step, "hero dead/missing");

        if (check.kind === "active") return this.dispatchActiveItemEffect(step, check, hero);
        if (check.kind === "stat") return this.dispatchStatItemEffect(step, check, hero);
        return this.dispatchLoopItemEffect(step, check, hero);
    }

    private dispatchActiveItemEffect(step: RunStep, check: ItemCheck, hero: CDOTA_BaseNPC_Hero): number {
        const item = hero.FindItemInInventory(step.subject);
        if (!item || item.IsNull()) {
            this.recordFail(step, "item not in inventory at effect step");
            return CAST_GAP;
        }
        if (item.GetLevel() < 1) item.SetLevel(1);
        hero.GiveMana(1000);
        const target = this.otherAliveHero(this.itemCarrier);
        const kind = ACTIVE_ITEM_KIND[step.subject] ?? "no_target";
        if (target) this.stageDuel(hero, target);

        const ctx: CheckCtx = { caster: hero, victim: target, itemOrAbility: item };
        const snap = check.check.snapshot(ctx);
        this.castByKind(hero, item, kind, target, this.itemCarrier);

        this.pending = {
            verify: () => {
                if (!this.castReleased(item)) {
                    this.requeueSync(step, "cast never released (no cooldown, still castable)");
                    return;
                }
                const reason = check.check.assert(ctx, snap);
                if (reason === undefined) this.recordPass(step, "effect verified");
                else this.recordFail(step, reason);
                this.afterEffectCleanup(step, hero);
            },
        };
        return verifyDelayFor(step.subject);
    }

    private dispatchStatItemEffect(step: RunStep, check: ItemCheck, hero: CDOTA_BaseNPC_Hero): number {
        const snap = this.statSnapshots.get(step.subject) ?? {};
        this.statSnapshots.delete(step.subject);
        const ctx: CheckCtx = { caster: hero, victim: undefined, itemOrAbility: hero.FindItemInInventory(step.subject) };
        const reason = check.check.assert(ctx, snap);
        if (reason === undefined) this.recordPass(step, "stat delta verified");
        else this.recordFail(step, reason);
        this.afterEffectCleanup(step, hero);
        return CAST_GAP;
    }

    /**
     * proc/counter/sampled: fire archer_arrow at a topped-up victim every
     * ~2.0s (VERIFY_DELAY + CAST_GAP) up to the item's attempt cap, grading
     * PASS on the first attempt whose assert() passes. "counter" items
     * (exactly every Nth hit) fall out of the same loop naturally — earlier
     * attempts are EXPECTED to fail assert(), so no special-casing is needed
     * versus the probabilistic "proc"/"sampled" kinds.
     */
    private dispatchLoopItemEffect(step: RunStep, check: ItemCheck, hero: CDOTA_BaseNPC_Hero): number {
        const item = this.resolveItemHandle(hero, step.subject);
        if (!item || item.IsNull()) {
            this.recordFail(step, "item not in inventory at effect step");
            return CAST_GAP;
        }
        const target = this.otherAliveHero(this.itemCarrier);
        if (!target) return this.requeue(step, "no live victim for arrow loop");
        const arrow = hero.FindAbilityByName("archer_arrow");
        if (!arrow || arrow.IsNull()) {
            this.recordFail(step, "no archer_arrow to drive the proc loop");
            return CAST_GAP;
        }

        const maxAttempts = this.loopCap(check, item);
        step.attempt = (step.attempt ?? 0) + 1;

        this.stageDuel(hero, target);
        target.GiveMana(1000);
        hero.GiveMana(1000);
        if (arrow.GetLevel() < 1) arrow.SetLevel(1);

        // Counter items (Dual Arrows, Astral Compass) fire their payoff on
        // exactly the Nth hit via a shared module counter that other sweep
        // steps' arrows also advance. Prime it so THIS single controlled arrow
        // is the Nth — otherwise the payoff lands on an unrelated arrow and the
        // verify sees only base damage (gate run #6 dual_arrows "drop 144").
        if (check.kind === "counter" && typeof check.attemptsFrom === "string") {
            primeCounterForTest(step.subject, hero.entindex(), Math.floor(item.GetSpecialValueFor(check.attemptsFrom)));
        }

        const ctx: CheckCtx = { caster: hero, victim: target, itemOrAbility: item };
        const snap = check.check.snapshot(ctx);
        hero.CastAbilityOnPosition(target.GetAbsOrigin(), arrow, this.itemCarrier);

        this.pending = { verify: () => this.verifyLoopAttempt(step, check, ctx, snap, maxAttempts, hero) };
        // Effect is an on-hit proc off a fired archer_arrow — wait the arrow's
        // own travel window, not the bare 0.6s (the projectile hasn't reached
        // the victim by then, so a proc-modifier/HP-drop assert would false-FAIL).
        return verifyDelayFor("archer_arrow");
    }

    private verifyLoopAttempt(
        step: RunStep,
        check: ItemCheck,
        ctx: CheckCtx,
        snap: Snapshot,
        maxAttempts: number,
        hero: CDOTA_BaseNPC_Hero,
    ): void {
        const reason = check.check.assert(ctx, snap);
        const attempt = step.attempt ?? 1;
        if (reason === undefined) {
            this.recordPass(step, `effect verified (attempt ${attempt}/${maxAttempts})`);
            this.afterEffectCleanup(step, hero);
            return;
        }
        if (attempt >= maxAttempts) {
            this.recordFail(step, `${reason} (cap ${maxAttempts} attempts exhausted)`);
            this.afterEffectCleanup(step, hero);
            return;
        }
        // Not yet — keep the attempt counter, try again next cycle. Goes
        // through the scheduler (never a raw array push) so it can't end up
        // stranded behind the match step.
        this.scheduler.retry(step);
    }

    private loopCap(check: ItemCheck, item: CDOTABaseAbility): number {
        if (typeof check.attemptsFrom === "number") return Math.max(1, check.attemptsFrom);
        const raw = check.attemptsFrom ? item.GetSpecialValueFor(check.attemptsFrom) : 0;
        // Counter items (Dual Arrows, Astral Compass) trigger their payoff on
        // exactly the Nth hit — but the counter only advances on hits that
        // CONNECT, and a bot can strafe out of a 1.3s arrow's path. Fire N+3
        // arrows, not exactly N, so up to 3 whiffs still let the Nth clean hit
        // land its follow-up; the first passing attempt is still the real Nth.
        return check.kind === "counter" ? Math.max(1, Math.floor(raw)) + 3 : attemptCapForProcChance(raw);
    }

    /** Removes the item after grading. Elemental bows are removed too (they
     * used to be kept for the merge step) so no two coexist during the per-bow
     * proc tests — otherwise the 3rd bow bought would auto-fuse via
     * shopPurchase.tryMergeElementalBow BEFORE its own proc test, and the fused
     * bow's random-element roll can't reliably prove that specific bow's arrow
     * (e.g. Raiju's lightning). The merge step re-buys all 3 fresh. */
    private afterEffectCleanup(step: RunStep, hero: CDOTA_BaseNPC_Hero): void {
        const item = hero.FindItemInInventory(step.subject);
        if (item && !item.IsNull()) hero.RemoveItem(item);
    }

    /**
     * Re-buys all 3 component bows fresh through the real shop path (they were
     * removed after their individual proc tests). Teleport to the shop, top up
     * gold, then buy in the verify closure — the VERIFY_DELAY wait clears
     * ShopZone's 0.25s isPlayerInside poll (same reason dispatchBuy defers its
     * buy to verify). The 3rd purchase auto-fuses via tryMergeElementalBow.
     */
    private dispatchMerge(step: RunStep): number {
        const hero = heroForPlayer(this.itemCarrier);
        if (!hero || hero.IsNull() || !hero.IsAlive()) {
            const live = this.firstAliveOf(this.roster);
            if (live !== undefined) this.itemCarrier = live;
        }
        const carrier = heroForPlayer(this.itemCarrier);
        if (!carrier || carrier.IsNull()) return this.requeue(step, "hero missing for merge check");

        const origin = shopPoints()[0];
        FindClearSpaceForUnit(carrier, GetGroundPosition(Vector(origin[0], origin[1], 0), carrier), true);
        let total = 0;
        for (const name of ELEMENTAL_BOW_COMPONENTS) {
            total += SHOP_ITEMS.find(i => i.internalName === name)?.cost ?? 0;
        }
        PlayerResource.SetGold(this.itemCarrier, total, true);

        this.pending = { verify: () => this.verifyMerge(step, carrier) };
        return VERIFY_DELAY;
    }

    private verifyMerge(step: RunStep, hero: CDOTA_BaseNPC_Hero): void {
        // Re-enable auto-fusion now that the individual proc tests are done, so
        // the 3rd buy fuses through the real shop path.
        this.shopPurchase.autoMergeEnabled = true;
        for (const name of ELEMENTAL_BOW_COMPONENTS) {
            if (!hero.FindItemInInventory(name)) this.shopPurchase.onBuyRequest(this.itemCarrier, name);
        }
        // The 3rd buy triggers shopPurchase.tryMergeElementalBow -> fused item.
        const ctx: CheckCtx = { caster: hero, victim: undefined, itemOrAbility: undefined };
        const reason = ELEMENTAL_BOW_MERGE_CHECK.check.assert(ctx, {});
        if (reason === undefined) this.recordPass(step, "elemental bow fused");
        else this.recordFail(step, reason);

        for (const name of [...ELEMENTAL_BOW_COMPONENTS, ELEMENTAL_BOW_ITEM]) {
            const leftover = hero.FindItemInInventory(name);
            if (leftover && !leftover.IsNull()) hero.RemoveItem(leftover);
        }
    }

    // -- Phase C: match ---------------------------------------------------------

    /**
     * Hands the roster to the real BotEngine (the same driver E2EBots.
     * driveWithEngine wraps) and polls GameRules.State_Get() for POST_GAME —
     * the transition GameMode.ts's onEntityKilled already drives via
     * SetGameWinner once the kill-count win threshold is hit ([E2E] WIN).
     * PASS on POST_GAME; FAIL on a hard timeout. Either way this always ends
     * in finish(), which is the only path that prints SUMMARY + done — so
     * `[QGATE] done` is guaranteed even if the match never resolves.
     */
    private dispatchMatch(step: RunStep): undefined {
        const engine = new BotEngine(this.shopZone, E2E_SMOKE_PROFILE);
        for (const playerId of this.roster) engine.addBot(playerId);
        engine.start();
        this.matchEngine = engine;

        // Poll for accumulated kills — finish as soon as the match has clearly
        // produced combat (MATCH_KILL_PROOF kills), which happens well before
        // the winning kill, so we print SUMMARY/done while the VM is still live
        // (never reaching the POST_GAME freeze). POST_GAME is still accepted as
        // a pass signal in case a win somehow lands between polls.
        const deadline = GameRules.GetGameTime() + MATCH_TIMEOUT_SECONDS;
        const poll = (): number | undefined => {
            if (this.finished) return undefined;
            // Read the custom kill counter GameMode.onEntityKilled maintains
            // ("archer_wars_score" net table, keyed by player owner) — NOT
            // PlayerResource.GetKills, which this custom game never updates
            // (it stayed 0 in gate run #5). This net-table value increments on
            // every kill, well before the winning kill / POST_GAME freeze.
            let kills = 0;
            for (const playerId of this.roster) {
                const row = CustomNetTables.GetTableValue("archer_wars_score", tostring(playerId)) as
                    | { kills?: number }
                    | undefined;
                if (row?.kills !== undefined) kills += row.kills;
            }
            if (kills >= MATCH_KILL_PROOF) {
                this.recordPass(step, `match live: ${kills} kills`);
                return this.finish();
            }
            if (GameRules.State_Get() === GameState.POST_GAME) {
                this.recordPass(step, "match reached POST_GAME");
                return this.finish();
            }
            if (GameRules.GetGameTime() >= deadline) {
                this.recordFail(step, `match timeout after ${MATCH_TIMEOUT_SECONDS}s (kills=${kills})`);
                return this.finish();
            }
            return MATCH_POLL_INTERVAL;
        };
        Timers.CreateTimer(MATCH_POLL_INTERVAL, poll);
        return undefined;
    }

    // -- shared helpers -----------------------------------------------------

    /**
     * Isolates the caster+victim on a clear verify pad at the arena center so
     * skillshots deterministically connect with the INTENDED victim. Root cause
     * this fixes (gate run #3): every hero seats in a tight spawn cluster, so a
     * cone/line projectile (grapple volley, spread shot, even a single arrow)
     * hit whatever clustered bot was in the path — NOT ctx.victim — and the
     * effect check inspected the untouched ctx.victim and false-FAILed a working
     * ability. Bots are never driven during Phase A/B, so once every other hero
     * is parked out on the spawn ring they stay put and the center pad stays
     * clear for the whole sweep. The victim is placed DUEL_DISTANCE directly in
     * front (+X) so a max-range grapple reels it >250u toward the caster.
     */
    private stageDuel(hero: CDOTA_BaseNPC_Hero, victim: CDOTA_BaseNPC_Hero): void {
        const parkR = ARENA.spawnRadius;
        const n = Math.max(1, this.roster.length);
        for (const pid of this.roster) {
            const other = heroForPlayer(pid);
            if (!other || other.IsNull() || other === hero || other === victim) continue;
            const ang = (pid / n) * 2 * Math.PI;
            const spot = GetGroundPosition(Vector(parkR * Math.cos(ang), parkR * Math.sin(ang), 0), other);
            FindClearSpaceForUnit(other, spot, true);
            other.Stop();
        }
        const [cx, cy] = ARENA.center;
        FindClearSpaceForUnit(hero, GetGroundPosition(Vector(cx, cy, 0), hero), true);
        FindClearSpaceForUnit(victim, GetGroundPosition(Vector(cx + DUEL_DISTANCE, cy, 0), victim), true);
        victim.Stop();
        victim.SetHealth(victim.GetMaxHealth());
        hero.SetHealth(hero.GetMaxHealth());
        // Face the caster at its victim so the cast animation reads on camera,
        // then lock the recording client's view onto the caster (demo only).
        hero.FaceTowards(victim.GetAbsOrigin());
        if (this.demo) PlayerResource.SetCameraTarget(DEMO_CAMERA_PLAYER, hero);
    }

    /**
     * Returns the item handle for `name`, falling back to the fused
     * `item_elemental_bow` when `name` is one of the 3 component bows and it's
     * no longer directly in inventory (auto-merged on the 3rd bow's purchase).
     * The fused bow procs all 3 elements per arrow, so a component's on-hit
     * proc (e.g. Raiju's lightning) still fires through it — testing the fused
     * bow's handle is a faithful stand-in for the consumed component.
     */
    private resolveItemHandle(hero: CDOTA_BaseNPC_Hero, name: string): CDOTA_Item | undefined {
        const direct = hero.FindItemInInventory(name);
        if (direct && !direct.IsNull()) return direct;
        if ((ELEMENTAL_BOW_COMPONENTS as readonly string[]).includes(name)) {
            const fused = hero.FindItemInInventory(ELEMENTAL_BOW_ITEM);
            if (fused && !fused.IsNull()) return fused;
        }
        return direct;
    }

    private castByKind(
        hero: CDOTA_BaseNPC_Hero,
        ability: CDOTABaseAbility,
        kind: CastKind,
        target: CDOTA_BaseNPC_Hero | undefined,
        playerId: PlayerID,
    ): void {
        if (kind === "no_target") {
            hero.CastAbilityNoTarget(ability, playerId);
        } else if (kind === "unit" && target) {
            hero.CastAbilityOnTarget(target, ability, playerId);
        } else {
            const at = target ? target.GetAbsOrigin() : (hero.GetAbsOrigin() + RandomVector(400)) as Vector;
            hero.CastAbilityOnPosition(at, ability, playerId);
        }
    }

    /** Consumed handle (charge spent, item destroyed) also counts as released. */
    private castReleased(ability: CDOTABaseAbility): boolean {
        if (!ability || ability.IsNull()) return true;
        if (ability.GetCooldownTimeRemaining() > 0.01) return true;
        return !ability.IsFullyCastable();
    }

    private otherAliveHero(selfId: PlayerID): CDOTA_BaseNPC_Hero | undefined {
        for (const playerId of this.roster) {
            if (playerId === selfId) continue;
            const hero = heroForPlayer(playerId);
            if (hero && !hero.IsNull() && hero.IsAlive()) return hero;
        }
        return undefined;
    }

    private firstAliveOf(roster: PlayerID[]): PlayerID | undefined {
        for (const playerId of roster) {
            const hero = heroForPlayer(playerId);
            if (hero && !hero.IsNull() && hero.IsAlive()) return playerId;
        }
        return undefined;
    }

    private heroNameFor(playerId: PlayerID): string {
        const hero = heroForPlayer(playerId);
        return hero && !hero.IsNull() ? hero.GetUnitName() : "?";
    }

    private markIfNeeded(step: RunStep): void {
        const subject = step.phase === "abilities" ? this.heroNameFor(step.playerId) : step.subject;
        const key = `${step.phase}/${subject}`;
        if (key === this.lastMarkKey) return;
        this.lastMarkKey = key;
        print(`[QGATE] MARK ${key} t=${GameRules.GetGameTime()}`);
    }

    private requeue(step: RunStep, reason: string): number {
        this.requeueSync(step, reason);
        return CAST_GAP;
    }

    private requeueSync(step: RunStep, reason: string): void {
        step.retries++;
        if (step.retries > MAX_RETRIES) {
            this.recordFail(step, `gave up after ${MAX_RETRIES} retries (${reason})`);
            return;
        }
        print(`[QGATE] retry p${step.playerId} ${step.subject}: ${reason}`);
        this.scheduler.retry(step);
    }

    private recordPass(step: RunStep, detail: string): void {
        this.passCount++;
        print(`[QGATE] PASS ${step.phase} ${step.subject} (${detail})`);
    }

    private recordFail(step: RunStep, reason: string): void {
        this.failCount++;
        print(`[QGATE] FAIL ${step.phase} ${step.subject} (${reason})`);
    }

    /** Only path that prints SUMMARY + done — guarded so a stray double-call
     * (e.g. a defensive fallback firing alongside the match phase's own
     * completion) can never print `done` twice. */
    private finish(): undefined {
        if (this.finished) return undefined;
        this.finished = true;
        // Release the match driver deterministically: think timers end on their
        // next fire and the entity_hurt subscription is dropped now, instead of
        // lingering until POST_GAME (or a later engine) happens to retire it.
        if (this.matchEngine !== undefined) {
            this.matchEngine.stop();
            this.matchEngine = undefined;
        }
        print(`[QGATE] SUMMARY pass=${this.passCount} fail=${this.failCount}`);
        print("[QGATE] done");
        return undefined;
    }
}
