import { heroForPlayer } from "../lib/heroResolve";
import { canPurchase } from "../lib/shopEligibility";
import { ShopZone } from "../systems/shopZone";
import { applyAimError, interceptPoint } from "./aim";
import { DifficultyParams } from "./difficulty";
import { DodgeAssessment, assessThreat, mostUrgent } from "./dodge";
import { CanPath, ProgressTracker, pursuitDestination, rollHuntWaypoint, updateProgress } from "./huntNav";
import { botDiagVerbose, combatDiag } from "./combatDiag";
import { AbilityState, CastPlan, adviseKit, isSniperBandHero, kitAbilityNames, preferredEngageBand } from "./kits/kitAdvisor";
import { BotSnapshot, EnemyInfo, Perception } from "./perception";
import { BotPersona } from "./persona";
import { PlannedPurchase, nextPurchase, shouldCommitToShop, shouldShop } from "./shopBrain";
import { validationLedger } from "../systems/validationLedger";
import { selectTarget } from "./targetSelect";
import { Vec2, add, dist, len, normalize, perp, rotate, scale, sub, vec } from "./vec";

/**
 * One bot = one BotAgent (design spec §FSM states): a reflex layer that can
 * interrupt with a dodge/Fade, then a macro FSM (HUNT/ENGAGE/RETREAT/SHOP).
 * All decisions delegate to the pure, tested modules; this file only
 * translates snapshots in and hero orders out.
 */
type BotState = "hunt" | "engage" | "retreat" | "shop";

const DODGE_LOCK_SECONDS = 0.4;
/**
 * How long ENGAGE holds all new orders after issuing a cast. Turning to face
 * the target plus the cast point (0.2-0.4s) exceeds the 0.25s think tick, so
 * re-issuing orbit-move + cast every tick cancels the windup forever — the
 * 2026-07-07 EngineDrive smoke: ~39 cast orders/s, zero arrows released,
 * zero kills in 10 min (arrowBlocked=0 proved the cooldown never started).
 * Expiry doubles as the stuck-cast timeout (target fled out of range).
 */
const CAST_HOLD_SECONDS = 0.9;
const WAYPOINT_REACHED = 200;
const WAYPOINT_TIMEOUT_SECONDS = 5;
const HUNT_RANGE = 2500;
/** Nothing seen/heard this long → head for the field center (shop + action). */
const NO_CONTACT_ROAM_SECONDS = 10;
const ORBIT_STEP_RADIANS = 0.45;
const CLUSTER_RADIUS = 350;
const DETONATE_NEAR_TARGET = 300;
/**
 * How long a target survives a brief excursion out of ENGAGE. Losing the id
 * the instant a bot dips into HUNT/RETREAT (fog flicker, one dodge step) threw
 * away selectTarget's stickiness bonus, so re-engaging picked a "new" target
 * and paid the 200-400 ms target-switch hold-fire again — churn no human has.
 */
const TARGET_MEMORY_SECONDS = 3;

export class BotAgent {
    public params: DifficultyParams;
    private state: BotState = "hunt";
    private currentTargetId?: PlayerID;
    private dodgeLockUntil = 0;
    private holdFireUntil = 0;
    /** No new engage orders before this while a cast order is in flight. */
    private castHoldUntil = 0;
    /**
     * True for the first tick after a cast order: the order can still be queued
     * (turn not started), so GetCurrentActiveAbility() is legitimately empty
     * and probing it would cancel the cast we just issued.
     */
    private castOrderPending = false;
    /** Last tick spent in ENGAGE — feeds TARGET_MEMORY_SECONDS. */
    private lastEngageAt = -1e9;
    /** Reused across reflex() calls: one array instead of one per tick per bot. */
    private readonly assessmentScratch: DodgeAssessment[] = [];
    private waypoint?: Vec2;
    private waypointSetAt = 0;
    private lastSeenEnemyPos?: Vec2;
    /** Stuck watchdog sample while a hunt destination is active. */
    private progress?: ProgressTracker;
    /** Last tick with a visible enemy or a live sighting memory. */
    private lastContactAt = 0;
    /** One-shot beeline home after respawn, set while dead (think()'s dead-bot branch). */
    private shopOnRespawn = false;
    /** Validation build-order rotation seed for this bot (assigned in ctor). */
    private readonly shopRotate!: number;

    constructor(
        public readonly playerId: PlayerID,
        params: DifficultyParams,
        private readonly persona: BotPersona,
        private readonly perception: Perception,
        private readonly shopZone: ShopZone,
        private readonly rng: () => number = () => RandomFloat(0, 1),
        // GridNav reachability at the engine boundary — injectable for tests.
        private readonly canPath: CanPath = (from, to) =>
            GridNav.CanFindPath(Vector(from.x, from.y, 0), Vector(to.x, to.y, 0)),
        // How a completed buy is executed. Default = direct spend+add (kept for
        // standalone/tests); real matches inject systems/shopPurchase.onBuyRequest
        // so bot buys go through the SAME authentic path humans use — re-checking
        // eligibility, sending the confirmation, and firing the elemental-bow
        // fusion (lib/elementalBow). See BotEngine.
        private readonly purchase: (playerId: PlayerID, planned: PlannedPurchase) => void = (pid, planned) => {
            PlayerResource.SpendGold(pid, planned.cost, ModifyGoldReason.PURCHASE_ITEM);
            const h = heroForPlayer(pid);
            if (h && !h.IsNull()) h.AddItemByName(planned.itemName);
        },
        // Validation build-order rotation seed (shopBrain.nextPurchase). Defaults
        // to playerId so each bot marches a distinct rotated slice; a designated
        // bow-carrier is handed BOW_CARRIER_ROTATE so it buys all 3 elemental
        // bows first and the fusion surfaces on the recording. Ignored for
        // real-match tiers (nextPurchase rotates only the validation order).
        shopRotate?: number,
    ) {
        this.params = params;
        this.shopRotate = shopRotate ?? playerId;
    }

    /**
     * Getting hit reveals the attacker's direction even through fog — the
     * War3-honest response to being sniped from outside vision. Feeds the
     * same last-sighting memory hunt() already chases, so a full-HP bot that
     * takes an arrow turns toward the shooter instead of ignoring it until
     * the retreat threshold (seen live 2026-07-05: bots idle under long-range
     * fire until ~30% HP, then only ran).
     */
    onDamaged(attackerPos: Vec2): void {
        this.lastSeenEnemyPos = attackerPos;
    }

    think(): void {
        const hero = heroForPlayer(this.playerId); // bots: assigned, not selected
        if (!hero || hero.IsNull()) return; // respawn pending or class swap in flight
        if (!hero.IsAlive()) {
            // Dead bots tick only the SHOP brain (design spec §Error handling):
            // queue a beeline-home the instant the next purchase is affordable.
            if (
                this.params.shoppingTier !== "none" &&
                shouldShop(PlayerResource.GetGold(this.playerId), nextPurchase(this.ownedItems(hero), this.params.shoppingTier, this.shopRotate))
            ) {
                this.shopOnRespawn = true;
            }
            return;
        }
        const snap = this.perception.snapshotFor(
            hero,
            this.playerId,
            this.params.reactionMs,
            this.shopZone.isPlayerInside(this.playerId),
        );

        if (snap.now < this.dodgeLockUntil) return; // let the dodge order run
        if (snap.enemies.length > 0 || this.lastSeenEnemyPos) this.lastContactAt = snap.now;
        if (this.reflex(hero, snap)) return;

        // ONE inventory scan + build-order lookup per tick, threaded into both
        // readers (nextState's gold gate and shop()'s purchase) — they used to
        // recompute the identical answer twice on every shop-eligible tick.
        // ("none" never buys, so skip the inventory scan entirely for that tier.)
        const next =
            this.params.shoppingTier === "none"
                ? undefined
                : nextPurchase(this.ownedItems(hero), this.params.shoppingTier, this.shopRotate);

        const prevState = this.state;
        this.state = this.nextState(snap, next);
        if (this.state !== prevState && botDiagVerbose()) {
            // Transition log (low-volume, diagnostics-gated): makes combat
            // liveness visible — pairs with the [BotEngine] heartbeat counters.
            print(
                `[BotAgent] p${this.playerId} ${prevState} -> ${this.state}` +
                    ` (${snap.enemies.length} enemy visible)`,
            );
        }
        if (this.state !== "hunt") this.progress = undefined; // watchdog is hunt-only
        this.tryLocate(hero, snap, this.state);
        if (this.state === "engage") this.engage(hero, snap);
        else if (this.state === "retreat") this.retreat(hero, snap);
        else if (this.state === "shop") this.shop(hero, snap, next);
        else this.hunt(hero, snap);
    }

    // ---- reflex layer -------------------------------------------------

    private reflex(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): boolean {
        if (snap.threats.length === 0) return false; // nothing in the air — skip the whole layer
        const assessments = this.assessmentScratch;
        assessments.length = 0; // reused buffer: no per-tick allocation
        for (const t of snap.threats) {
            const a = assessThreat(t, snap.selfPos, snap.now);
            if (a) assessments.push(a);
        }
        const urgent = mostUrgent(assessments);
        if (!urgent) return false;

        if (this.shouldFade(snap, assessments)) {
            const fade = hero.FindAbilityByName("archer_fade");
            if (fade && fade.IsFullyCastable()) {
                hero.CastAbilityNoTarget(fade, this.playerId);
                validationLedger.observeAbility(this.playerId, "archer_fade", snap.now);
                return true;
            }
        }

        if (this.rng() >= this.params.dodgeChance) return false;
        hero.MoveToPosition(this.groundVector(urgent.escape));
        this.dodgeLockUntil = snap.now + DODGE_LOCK_SECONDS;
        return true;
    }

    private shouldFade(snap: BotSnapshot, assessments: DodgeAssessment[]): boolean {
        const rule = this.params.fadeRule;
        if (rule === "never") return false;
        if (rule === "lowHp") return snap.selfHpPct <= 0.35;
        // bigThreat: a volley (2+ simultaneous threats) or an unescapable zone.
        const big =
            assessments.length >= 2 ||
            assessments.some(a => a.record.kind === "zone" && a.timeToImpact < 0.3);
        if (rule === "bigThreat") return big;
        // optimal: also when the arrow is too close to outrun.
        return big || assessments.some(a => a.timeToImpact < 0.25);
    }

    // ---- macro FSM -----------------------------------------------------

    private nextState(snap: BotSnapshot, next: PlannedPurchase | undefined): BotState {
        let threshold = this.params.retreatHpPct;
        if (this.params.dynamicRetreat && snap.enemies.length >= 2) {
            threshold = Math.min(0.5, threshold + 0.1); // outnumbered → leave earlier
        }
        if (snap.selfHpPct <= threshold && snap.enemies.length > 0) return "retreat";

        const hasGold = shouldShop(snap.gold, next);
        // enemies are sorted nearest-first (perception); undefined = none visible.
        const nearestEnemyDist = snap.enemies.length > 0 ? snap.enemies[0].distance : undefined;
        if (
            shouldCommitToShop({
                hasGold,
                insideShopZone: snap.insideShopZone,
                shopOnRespawn: this.shopOnRespawn,
                nearestEnemyDist,
            })
        ) {
            return "shop";
        }
        // Beeline no longer worth it (build complete or unaffordable) → drop it,
        // so a stale respawn flag can't pin a broke bot to the shop forever. The
        // flag is otherwise cleared only by a completed purchase (see shop()).
        if (!hasGold) this.shopOnRespawn = false;

        if (snap.enemies.length > 0) return "engage";
        return "hunt";
    }

    private engage(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): void {
        this.forgetStaleTarget(snap.now); // memory expires on elapsed time, not on FSM path
        // EnemyInfo IS a TargetCandidate (same `playerId`/`pos`/`hpPct` fields),
        // so the snapshot array passes straight through — no per-tick re-map.
        const targetId = selectTarget(snap.selfPos, snap.enemies, this.currentTargetId) as PlayerID | undefined;
        if (targetId === undefined) return this.hunt(hero, snap);
        this.lastEngageAt = snap.now;

        if (targetId !== this.currentTargetId) {
            this.currentTargetId = targetId;
            // Human target-switch pause: 200-400 ms of movement without firing.
            this.holdFireUntil = snap.now + 0.2 + this.rng() * 0.2;
        }
        const enemy = snap.enemies.find(e => e.playerId === targetId);
        if (!enemy) return;
        this.lastSeenEnemyPos = enemy.pos;

        combatDiag.engageTicks++;
        // Let an in-flight cast finish: any move/cast order now would cancel
        // the windup (see CAST_HOLD_SECONDS). GetCurrentActiveAbility clears
        // once the cast completes or aborts, so this never over-holds — but on
        // the FIRST tick after the order the ability is not active YET (the
        // order is still queued), so that tick holds on the timer alone.
        if (snap.now < this.castHoldUntil && (this.castOrderPending || hero.GetCurrentActiveAbility() !== undefined)) {
            this.castOrderPending = false; // only the tick right after the order
            combatDiag.windupHolds++;
            return;
        }
        this.orbit(hero, snap, enemy);
        if (snap.now < this.holdFireUntil) {
            combatDiag.holdFireSkips++;
            return;
        }

        // kitTier 0 = basic arrow only: adviseKit would return undefined anyway,
        // so skip building the ability states (one FindAbilityByName per kit
        // ability) entirely on the tier that can never use them.
        if (this.params.kitTier >= 1) {
            const heroName = hero.GetUnitName();
            const plan = adviseKit(heroName, this.kitContext(snap, enemy), this.abilityStates(hero, heroName));
            if (plan) {
                combatDiag.kitPlans++;
                return this.executeCast(hero, snap, plan);
            }
        }
        this.fireArrow(hero, snap, enemy);
    }

    private retreat(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): void {
        this.forgetStaleTarget(snap.now);
        let away = vec(0, 0);
        for (const e of snap.enemies) away = add(away, normalize(sub(snap.selfPos, e.pos)));
        // Straight-away can point past the rim wall (unpathable = frozen bot);
        // sidestep along it instead.
        const awayDir = normalize(away);
        const flightPaths = [awayDir, perp(awayDir, 1), perp(awayDir, -1)].map(d =>
            add(snap.selfPos, scale(d, 600)),
        );
        const dest = flightPaths.find(p => this.canPath(snap.selfPos, p)) ?? flightPaths[0];
        hero.MoveToPosition(this.groundVector(dest));

        if (this.params.fadeRule !== "never" && snap.selfHpPct <= 0.25) {
            const fade = hero.FindAbilityByName("archer_fade");
            if (fade && fade.IsFullyCastable()) {
                hero.CastAbilityNoTarget(fade, this.playerId);
                validationLedger.observeAbility(this.playerId, "archer_fade", snap.now);
            }
        }
        if (this.params.useItemActives) {
            const burst = hero.FindItemInInventory("item_burst_gem");
            if (burst && burst.IsFullyCastable()) {
                hero.CastAbilityNoTarget(burst, this.playerId);
                validationLedger.observeItemUsed(this.playerId, "item_burst_gem", snap.now);
            }
        }
        // Hard/Unfair kite: keep firing at the nearest chaser while fleeing.
        if (this.params.kitTier >= 2 && snap.enemies.length > 0) {
            this.fireArrow(hero, snap, snap.enemies[0]);
        }
    }

    private shop(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, next: PlannedPurchase | undefined): void {
        if (!next) return this.hunt(hero, snap);
        if (!snap.insideShopZone) {
            // No shop on this map at all → nothing to walk to; hunt instead of
            // standing still (nearestShopPos returns undefined for no origins).
            if (!snap.shopPos) return this.hunt(hero, snap);
            hero.MoveToPosition(this.groundVector(snap.shopPos));
            return;
        }
        // Same rule humans face (systems/shopPurchase.ts): in zone + enough gold.
        if (canPurchase({ insideShopZone: true, gold: snap.gold, cost: next.cost })) {
            // Route through the injected buyer (real matches: the shared shop
            // handler, so gold-spend, confirmation and elemental-bow fusion all
            // fire exactly as for a human buy).
            this.purchase(this.playerId, next);
            this.shopOnRespawn = false;
            validationLedger.observeItemBought(this.playerId, next.itemName, snap.now);
        }
    }

    private hunt(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): void {
        this.forgetStaleTarget(snap.now);

        // Stuck watchdog: an active destination with no ground covered means
        // the move order silently no-op'd (unpathable point, wall-pinned
        // path) — drop it and pick again instead of standing forever.
        if (this.lastSeenEnemyPos || this.waypoint) {
            const p = updateProgress(this.progress, snap.selfPos, snap.now);
            this.progress = p.tracker;
            if (p.stuck) {
                this.lastSeenEnemyPos = undefined;
                this.waypoint = undefined;
            }
        } else {
            this.progress = undefined;
        }

        // Chase the last sighting first, then roam weighted-random waypoints.
        if (this.lastSeenEnemyPos) {
            if (dist(snap.selfPos, this.lastSeenEnemyPos) < WAYPOINT_REACHED) {
                this.lastSeenEnemyPos = undefined;
            } else {
                // An unpathable sighting (past the rim wall) clamps back onto the field.
                hero.MoveToPosition(this.groundVector(pursuitDestination(snap.selfPos, this.lastSeenEnemyPos, this.canPath)));
                return;
            }
        }
        // Re-roll on arrival OR on timeout (belt-and-braces with the
        // watchdog: a slow crawl along a wall still gets unstuck).
        if (
            !this.waypoint ||
            dist(snap.selfPos, this.waypoint) < WAYPOINT_REACHED ||
            snap.now - this.waypointSetAt > WAYPOINT_TIMEOUT_SECONDS
        ) {
            this.waypoint = rollHuntWaypoint({
                selfPos: snap.selfPos,
                rng: this.rng,
                canPath: this.canPath,
                huntRange: HUNT_RANGE,
                preferCenter: snap.now - this.lastContactAt > NO_CONTACT_ROAM_SECONDS,
            });
            this.waypointSetAt = snap.now;
            this.progress = undefined; // fresh destination, fresh watchdog window
        }
        hero.MoveToPosition(this.groundVector(this.waypoint));
    }

    /**
     * Drops the engage target only once the excursion out of ENGAGE stops
     * being brief (TARGET_MEMORY_SECONDS) — a one-tick dip into HUNT/RETREAT
     * keeps it, so re-engaging the same enemy keeps selectTarget's stickiness
     * bonus and doesn't re-trigger the target-switch hold-fire.
     */
    private forgetStaleTarget(now: number): void {
        if (now - this.lastEngageAt > TARGET_MEMORY_SECONDS) this.currentTargetId = undefined;
    }

    // ---- locate (shared across all states, see tryLocate rules) --------

    /**
     * Locate out of the hunt-only path: "hunting" tier casts on the resolved
     * state, "offCooldown"/"noVisibleEnemy" apply regardless of state.
     */
    private tryLocate(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, state: BotState): void {
        const rule = this.params.locateRule;
        let allowed: boolean;
        if (rule === "never") allowed = false;
        else if (rule === "noVisibleEnemy") allowed = snap.enemies.length === 0;
        else if (rule === "hunting") allowed = state === "hunt";
        else allowed = true; // offCooldown — cast whenever castable, any state
        if (!allowed) return;

        const locate = hero.FindAbilityByName("archer_locate");
        if (locate && locate.IsFullyCastable()) {
            hero.CastAbilityNoTarget(locate, this.playerId);
            validationLedger.observeAbility(this.playerId, "archer_locate", snap.now);
        }
    }

    // ---- combat helpers ------------------------------------------------

    /** Strafe-orbit: move to a point rotated around the target at the preferred band. */
    private orbit(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, enemy: EnemyInfo): void {
        // Band comes from the kit table (kits/kitAdvisor), the single home for
        // the snipe range — and it covers BOTH snipe classes, including the
        // tier-locked Deadeye on base hero npc_dota_hero_sniper.
        const heroName = hero.GetUnitName();
        const band = preferredEngageBand(heroName);
        // Clamp inside archer_arrow's 1500 cast range even for max-persona snipers.
        const preferred = Math.min((band + this.persona.rangeOffset) * (2 - this.persona.aggression), 1350);
        // Sniper Take Aim: hold still in band when nothing threatens.
        if (
            isSniperBandHero(heroName) &&
            snap.threats.length === 0 &&
            Math.abs(enemy.distance - preferred) < 150
        ) {
            return;
        }
        const toSelf = normalize(sub(snap.selfPos, enemy.pos));
        const dest = add(enemy.pos, scale(rotate(toSelf, ORBIT_STEP_RADIANS * this.persona.orbitDir), preferred));
        // A strafe point past the rim wall would no-op the order and freeze
        // the bot mid-fight — close on the target instead.
        hero.MoveToPosition(this.groundVector(this.canPath(snap.selfPos, dest) ? dest : enemy.pos));
    }

    private fireArrow(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, enemy: EnemyInfo): void {
        combatDiag.arrowAttempts++;
        const arrow = hero.FindAbilityByName("archer_arrow");
        if (!arrow || !arrow.IsFullyCastable()) {
            combatDiag.arrowNotCastable++;
            return;
        }
        const speed = arrow.GetSpecialValueFor("speed");
        let aimAt = enemy.pos;
        if (this.params.leadPrediction === "linear") {
            aimAt = interceptPoint(snap.selfPos, enemy.pos, enemy.vel, speed);
        } else if (this.params.leadPrediction === "jitter") {
            // Humans don't fully trust a juking target's velocity — damp it.
            aimAt = interceptPoint(snap.selfPos, enemy.pos, scale(enemy.vel, 0.8), speed);
        }
        const withError = applyAimError(snap.selfPos, aimAt, this.params.aimErrorSigmaDeg, this.rng);
        hero.CastAbilityOnPosition(this.groundVector(withError), arrow, this.playerId);
        this.castHoldUntil = snap.now + CAST_HOLD_SECONDS;
        this.castOrderPending = true;
        combatDiag.arrowCasts++;
        validationLedger.observeAbility(this.playerId, "archer_arrow", snap.now);
    }

    private executeCast(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, plan: CastPlan): void {
        const ability = hero.FindAbilityByName(plan.abilityName);
        if (!ability || !ability.IsFullyCastable()) return;
        if (plan.targetPos) {
            const withError = applyAimError(snap.selfPos, plan.targetPos, this.params.aimErrorSigmaDeg, this.rng);
            hero.CastAbilityOnPosition(this.groundVector(withError), ability, this.playerId);
        } else {
            hero.CastAbilityNoTarget(ability, this.playerId);
        }
        this.castHoldUntil = snap.now + CAST_HOLD_SECONDS;
        this.castOrderPending = true;
        validationLedger.observeAbility(this.playerId, plan.abilityName, snap.now);
    }

    private kitContext(snap: BotSnapshot, enemy: EnemyInfo) {
        const clusterCount = snap.enemies.filter(e => dist(e.pos, enemy.pos) <= CLUSTER_RADIUS).length;
        // Charges arrive on the snapshot (perception owns every engine read);
        // the decision layer only measures them against the current target.
        const plantedCharges = snap.ownCharges.filter(c => dist(c, enemy.pos) <= DETONATE_NEAR_TARGET).length;
        return {
            selfHpPct: snap.selfHpPct,
            target: {
                pos: enemy.pos,
                hpPct: enemy.hpPct,
                distance: enemy.distance,
                stationary: len(enemy.vel) < 50,
            },
            clusterCount,
            plantedCharges,
            kitTier: this.params.kitTier,
        };
    }

    /**
     * Castability probe for exactly the abilities this hero's kit can name
     * (derived from the kit table, so a new class can never drift out of it).
     */
    private abilityStates(hero: CDOTA_BaseNPC_Hero, heroName: string): AbilityState[] {
        return kitAbilityNames(heroName).map(name => {
            const ability = hero.FindAbilityByName(name);
            return { name, castable: ability != null && ability.IsFullyCastable() };
        });
    }

    private ownedItems(hero: CDOTA_BaseNPC_Hero): string[] {
        const names: string[] = [];
        for (let slot = 0; slot < 9; slot++) {
            const item = hero.GetItemInSlot(slot);
            if (item) names.push(item.GetAbilityName());
        }
        return names;
    }

    private groundVector(p: Vec2): Vector {
        return GetGroundPosition(Vector(p.x, p.y, 0), undefined);
    }
}
