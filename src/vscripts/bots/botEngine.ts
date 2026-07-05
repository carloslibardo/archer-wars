import { ShopZone } from "../systems/shopZone";
import { BotAgent } from "./botAgent";
import { DifficultyParams, difficultyFromConvar } from "./difficulty";
import { Perception } from "./perception";
import { personaFor } from "./persona";
import { threatRegistry } from "./threatRegistrySingleton";

/**
 * Owns the bot roster and think cadence (design spec §Architecture).
 * One Perception (shared velocity tracks), one BotAgent per fake client,
 * each on its own persona-jittered timer so nine bots never act in
 * lockstep. Difficulty resolves from `archer_wars_bot_difficulty` at
 * addBot time unless a profile override (e2e smoke) is supplied.
 */
const BASE_THINK_INTERVAL = 0.25;

interface AgentEntry {
    agent: BotAgent;
    interval: number;
}

export class BotEngine {
    private readonly perception = new Perception(threatRegistry);
    private readonly agents = new Map<PlayerID, AgentEntry>();
    private started = false;

    constructor(
        private readonly shopZone: ShopZone,
        private readonly profileOverride?: DifficultyParams,
    ) {}

    addBot(playerId: PlayerID): void {
        if (!PlayerResource.IsFakeClient(playerId)) return; // humans are never bot-driven
        if (this.agents.has(playerId)) return;
        const params = this.profileOverride ?? difficultyFromConvar(Convars.GetInt("archer_wars_bot_difficulty") ?? 1);
        const persona = personaFor(playerId);
        const entry: AgentEntry = {
            agent: new BotAgent(playerId, params, persona, this.perception, this.shopZone),
            interval: BASE_THINK_INTERVAL * persona.thinkJitter,
        };
        this.agents.set(playerId, entry);
        print(`[BOTS] agent added: player ${playerId} difficulty ${params.name}`);
        // Late-seated bot (engine already running): give it a think timer now
        // instead of waiting for a start() that already happened.
        if (this.started) this.startAgentTimer(playerId, entry);
    }

    /** Starts all think timers. Idempotent. */
    start(): void {
        if (this.started) return;
        this.started = true;
        // Shared velocity tracks tick once per base interval, before agents.
        Timers.CreateTimer(BASE_THINK_INTERVAL, () => {
            this.perception.updateTracks();
            return BASE_THINK_INTERVAL;
        });
        // Being hit reveals the attacker's direction (BotAgent.onDamaged) —
        // without this, a bot sniped from beyond its vision never reacts
        // until its retreat threshold.
        ListenToGameEvent("entity_hurt", event => this.onEntityHurt(event), undefined);
        for (const [playerId, entry] of this.agents) {
            this.startAgentTimer(playerId, entry);
        }
        print(`[BOTS] engine started: ${this.agents.size} agent(s)`);
    }

    private onEntityHurt(event: EntityHurtEvent): void {
        const victim = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
        if (!victim || !victim.IsRealHero()) return;
        const entry = this.agents.get(victim.GetPlayerOwnerID());
        if (!entry) return; // humans / undriven players
        const attacker = EntIndexToHScript(event.entindex_attacker) as CDOTA_BaseNPC | undefined;
        if (!attacker || attacker.IsNull() || !attacker.IsRealHero()) return;
        if (attacker.GetTeamNumber() === victim.GetTeamNumber()) return;
        const pos = attacker.GetAbsOrigin();
        entry.agent.onDamaged({ x: pos.x, y: pos.y });
    }

    private startAgentTimer(playerId: PlayerID, entry: AgentEntry): void {
        Timers.CreateTimer(entry.interval + 0.01 * playerId, () => {
            entry.agent.think();
            return entry.interval;
        });
    }
}
