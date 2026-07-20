import { heroForPlayer } from "../lib/heroResolve";
import { ShopZone } from "../systems/shopZone";
import type { ShopPurchase } from "../systems/shopPurchase";
import { BotAgent } from "./botAgent";
import { drainCombatDiag } from "./combatDiag";
import { DifficultyParams, difficultyFromConvar } from "./difficulty";
import { Perception } from "./perception";
import { personaFor } from "./persona";
import { BOW_CARRIER_ROTATE, type ShoppingTier } from "./shopBrain";
import { threatRegistry } from "./threatRegistrySingleton";

/**
 * Owns the bot roster and think cadence (design spec §Architecture).
 * One Perception (shared velocity tracks), one BotAgent per fake client,
 * each on its own persona-jittered timer so nine bots never act in
 * lockstep. Difficulty resolves from `archer_wars_bot_difficulty` at
 * addBot time unless a profile override (e2e smoke) is supplied.
 */
const BASE_THINK_INTERVAL = 0.25;
/** Seconds between engine liveness heartbeat logs (real-game diagnostics). */
const HEARTBEAT_INTERVAL = 5;

interface AgentEntry {
    agent: BotAgent;
    interval: number;
}

/**
 * The engine currently allowed to drive bots. Two live engines would double
 * every think tick (two order streams per bot, jittering each other's casts)
 * and double the entity_hurt listener — so a second construction retires the
 * first instead of quietly stacking on top of it. Construction sites are
 * systems/e2eBots.driveWithEngine and systems/qualityGate (never both in one
 * run, by design; this is the tripwire if that ever changes).
 */
let activeEngine: BotEngine | undefined;

export class BotEngine {
    private readonly perception = new Perception(threatRegistry);
    private readonly agents = new Map<PlayerID, AgentEntry>();
    private started = false;
    private stopped = false;
    /** entity_hurt subscription, kept so stop() can unsubscribe. */
    private hurtListener?: EventListenerID;

    constructor(
        private readonly shopZone: ShopZone,
        private readonly profileOverride?: DifficultyParams,
        // Real matches inject the shared shop handler so bot buys go through the
        // authentic path (eligibility re-check + confirmation + elemental-bow
        // fusion). Absent (unit tests) → BotAgent's direct spend+add fallback.
        private readonly shopPurchase?: ShopPurchase,
        // Validation recording only: force every bot onto the broad "validation"
        // build order regardless of difficulty tier. Real matches leave it unset.
        private readonly shoppingTierOverride?: ShoppingTier,
        // Validation recording only: force a locate cast cadence (difficulty 3's
        // "hunting" gate almost never opens in a hot FFA, so locate never surfaces
        // on video). "offCooldown" casts it whenever castable. Real matches unset.
        private readonly locateRuleOverride?: DifficultyParams["locateRule"],
        // Validation recording only: the one bot handed BOW_CARRIER_ROTATE so it
        // buys all 3 elemental bows first and the fusion surfaces on the recording.
        // Every other bot keeps its playerId rotation seed. Real matches unset.
        private readonly bowCarrierPlayerId?: PlayerID,
        // Showcase recording only (spec 2026-07-14, archer_wars_e2e_diffmix): a
        // per-playerId difficulty tier so ONE match contains every tier — the
        // Shadow bot unfair, foes spread. Takes precedence over profileOverride
        // and the convar for any bot present in the map. Real matches unset.
        private readonly perBotDifficulty?: ReadonlyMap<PlayerID, DifficultyParams>,
    ) {
        if (activeEngine !== undefined && activeEngine !== this) {
            print("[BotEngine] WARNING: a second engine was constructed — retiring the previous one");
            activeEngine.stop();
        }
        activeEngine = this;
    }

    addBot(playerId: PlayerID): void {
        // NO IsFakeClient gate here. Real-match fill bots are seated via
        // GameRules.AddBotPlayerWithEntityScript (see E2EBots.startFill) — the
        // cheat-free API that works on retail clients — and those bots do NOT
        // register as fake clients (PlayerResource.IsFakeClient returns false
        // for them, just as they register neither a selected nor an assigned
        // hero, see lib/heroResolve.ts). The old `if (!IsFakeClient) return`
        // gate therefore silently rejected EVERY fill bot: the engine started
        // with 0 agents and no bot ever thought (2026-07-06 playtest: bots
        // stood idle at spawn with class nameplates but never moved). The smoke
        // test never caught it because e2e mode drives its console-seated fake
        // clients through a separate loop (E2EBots.think), not this engine.
        // The sole caller (E2EBots.driveWithEngine) passes only ids it just
        // created via AddBotPlayerWithEntityScript, so the roster is human-free
        // by construction — the engine trusts its curated caller.
        if (this.agents.has(playerId)) return;
        let params =
            this.perBotDifficulty?.get(playerId) ??
            this.profileOverride ??
            difficultyFromConvar(Convars.GetInt("archer_wars_bot_difficulty") ?? 1);
        if (this.shoppingTierOverride) params = { ...params, shoppingTier: this.shoppingTierOverride };
        if (this.locateRuleOverride) params = { ...params, locateRule: this.locateRuleOverride };
        const persona = personaFor(playerId);
        const shopPurchase = this.shopPurchase;
        const purchase = shopPurchase
            ? (pid: PlayerID, planned: { itemName: string; cost: number }) => shopPurchase.onBuyRequest(pid, planned.itemName)
            : undefined;
        // Designated bow-carrier buys the 3 elemental bows first (fusion on video);
        // every other bot keeps its playerId rotation seed (undefined = default).
        const shopRotate = this.bowCarrierPlayerId === playerId ? BOW_CARRIER_ROTATE : undefined;
        const entry: AgentEntry = {
            agent: new BotAgent(
                playerId, params, persona, this.perception, this.shopZone,
                undefined, undefined, purchase, shopRotate,
            ),
            interval: BASE_THINK_INTERVAL * persona.thinkJitter,
        };
        this.agents.set(playerId, entry);
        print(`[BotEngine] bot added: player ${playerId} difficulty ${params.name}`);
        // Late-seated bot (engine already running): give it a think timer now
        // instead of waiting for a start() that already happened.
        if (this.started) this.startAgentTimer(playerId, entry);
    }

    /** Number of bots the engine will drive — used by boot logs and tests. */
    public get driverCount(): number {
        return this.agents.size;
    }

    /** Starts all think timers. Idempotent; a stopped engine never restarts. */
    start(): void {
        if (this.started || this.stopped) return;
        this.started = true;
        // Shared velocity tracks tick once per base interval, before agents.
        // Guarded (see startAgentTimer): a throw here would drop this timer and
        // freeze velocity tracking for every bot.
        Timers.CreateTimer(BASE_THINK_INTERVAL, () => {
            if (this.halted()) return undefined; // timers.lua drops a timer that returns nil
            const [ok, err] = pcall(() => this.perception.updateTracks());
            if (!ok) print(`[BotEngine] perception tick error: ${tostring(err)}`);
            return BASE_THINK_INTERVAL;
        });
        // Being hit reveals the attacker's direction (BotAgent.onDamaged) —
        // without this, a bot sniped from beyond its vision never reacts
        // until its retreat threshold.
        this.hurtListener = ListenToGameEvent("entity_hurt", event => this.onEntityHurt(event), undefined);
        for (const [playerId, entry] of this.agents) {
            this.startAgentTimer(playerId, entry);
        }
        print(`[BotEngine] started: driving ${this.agents.size} bot(s)`);
        if (this.agents.size === 0) {
            // Loud tell for the exact regression fixed above: a real match with
            // fill bots seated but none registered here means the roster never
            // reached the engine. Should never fire now — kept as a tripwire.
            print("[BotEngine] WARNING: 0 agents — no bot will ever think");
        }
        this.startHeartbeat();
    }

    /**
     * Low-frequency liveness log so real-game bot activity is visible in the
     * console without a debugger: how many driven bots currently hold a live
     * hero. HeroList is tiny (<= player count) so heroForPlayer is cheap.
     */
    private startHeartbeat(): void {
        Timers.CreateTimer(HEARTBEAT_INTERVAL, () => {
            if (this.halted()) return undefined;
            let alive = 0;
            let seenPairs = 0;
            let arrowsReady = 0;
            const heroes: CDOTA_BaseNPC_Hero[] = [];
            for (const playerId of this.agents.keys()) {
                const hero = heroForPlayer(playerId);
                if (hero && !hero.IsNull() && hero.IsAlive()) {
                    alive++;
                    heroes.push(hero);
                    const arrow = hero.FindAbilityByName("archer_arrow");
                    if (arrow && arrow.IsFullyCastable()) arrowsReady++;
                }
            }
            // Combat-liveness diagnostics: how many enemy pairs currently pass
            // the same fog check Perception gates engagement on, and how many
            // bots could actually fire right now. "seen=0 forever" means the
            // engagement gate (CanEntityBeSeenByMyTeam) never opens; "seen>0,
            // no kills" points downstream (aim/cast).
            for (const a of heroes) {
                for (const b of heroes) {
                    if (a === b || a.GetTeamNumber() === b.GetTeamNumber()) continue;
                    if (a.CanEntityBeSeenByMyTeam(b)) seenPairs++;
                }
            }
            print(
                `[BotEngine] heartbeat: ${alive}/${this.agents.size} alive, ` +
                    `${seenPairs} seen-pair(s), ${arrowsReady} arrow(s) ready | ` +
                    drainCombatDiag(),
            );
            return HEARTBEAT_INTERVAL;
        });
    }

    private onEntityHurt(event: EntityHurtEvent): void {
        const victim = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
        // IsNull() before any method call: the handle can already be freed by
        // the time the event fires (same guard the attacker below has had).
        if (!victim || victim.IsNull() || !victim.IsRealHero()) return;
        const entry = this.agents.get(victim.GetPlayerOwnerID());
        if (!entry) return; // humans / undriven players
        const attacker = EntIndexToHScript(event.entindex_attacker) as CDOTA_BaseNPC | undefined;
        if (!attacker || attacker.IsNull() || !attacker.IsRealHero()) return;
        if (attacker.GetTeamNumber() === victim.GetTeamNumber()) return;
        const pos = attacker.GetAbsOrigin();
        entry.agent.onDamaged({ x: pos.x, y: pos.y });
    }

    /**
     * Stops driving: cancels every timer (they end by returning nil on their
     * next fire — timers.lua only re-inserts on a numeric return), drops the
     * entity_hurt subscription and clears the roster. Idempotent.
     */
    stop(): void {
        if (this.stopped) return;
        this.stopped = true;
        if (this.hurtListener !== undefined) {
            StopListeningToGameEvent(this.hurtListener);
            this.hurtListener = undefined;
        }
        this.agents.clear();
        if (activeEngine === this) activeEngine = undefined;
        print("[BotEngine] stopped");
    }

    /**
     * True once the engine is stopped OR the match is over: after POST_GAME
     * there is nothing to drive, and thinking on into the post-game freeze just
     * burns ticks (and spams orders at heroes the engine no longer controls).
     */
    private halted(): boolean {
        if (this.stopped) return true;
        if (GameRules.State_Get() >= GameState.POST_GAME) {
            this.stop();
            return true;
        }
        return false;
    }

    private startAgentTimer(playerId: PlayerID, entry: AgentEntry): void {
        Timers.CreateTimer(entry.interval + 0.01 * playerId, () => {
            if (this.halted()) return undefined;
            // timers.lua DROPS a timer whose callback throws — it only
            // re-inserts on success (see ExecuteTimers). So a single nil-index
            // in one think() would permanently kill that bot's loop: no
            // movement, no dodge, no retaliation, forever (the 2026-07-06
            // "bots frozen even when attacked" tell). think() is exercised by
            // no unit test and no smoke path (e2e uses its own driver), so a
            // latent throw is plausible. pcall keeps the timer alive and
            // surfaces the fault instead of silently freezing the bot.
            const [ok, err] = pcall(() => entry.agent.think());
            if (!ok) print(`[BotEngine] think() error, player ${playerId}: ${tostring(err)}`);
            return entry.interval;
        });
    }
}
