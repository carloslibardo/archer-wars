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

export class BotEngine {
    private readonly perception = new Perception(threatRegistry);
    private readonly agents = new Map<PlayerID, BotAgent>();
    private started = false;

    constructor(
        private readonly shopZone: ShopZone,
        private readonly profileOverride?: DifficultyParams,
    ) {}

    addBot(playerId: PlayerID): void {
        if (this.agents.has(playerId)) return;
        const params = this.profileOverride ?? difficultyFromConvar(Convars.GetInt("archer_wars_bot_difficulty") ?? 1);
        this.agents.set(playerId, new BotAgent(playerId, params, personaFor(playerId), this.perception, this.shopZone));
        print(`[BOTS] agent added: player ${playerId} difficulty ${params.name}`);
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
        for (const [playerId, agent] of this.agents) {
            const interval = BASE_THINK_INTERVAL * personaFor(playerId).thinkJitter;
            Timers.CreateTimer(interval + 0.01 * playerId, () => {
                agent.think();
                return interval;
            });
        }
        print(`[BOTS] engine started: ${this.agents.size} agent(s)`);
    }
}
