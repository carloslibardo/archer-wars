import { DIFFICULTY_ORDER } from "../bots/difficulty";
import { MAX_PLAYER_SLOTS, firstHumanSeat } from "../lib/playerSlots";
import { normalizeFlag } from "../lib/wireFlags";

/**
 * Host-only pre-game bot-selection panel backend. The host picks (1) whether to
 * fill empty FFA slots with bots, (2) how many bots (0..9, clamped to empty
 * slots), and (3) a single difficulty for all bots. Choices arrive as
 * client->server CustomGameEvents and are written to the convars the bot engine
 * reads when it seats bots at GAME_IN_PROGRESS:
 *   archer_wars_fill_bots       fill on/off (systems/e2eBots.ts#fillBotsEnabled)
 *   archer_wars_bot_count       host-chosen count, -1 = fill all (e2eBots.startFill)
 *   archer_wars_bot_difficulty  0..3 (bots/botEngine.ts reads it per-bot at addBot)
 *
 * Authorization mirrors DifficultyChat: only the first connected human (the
 * host) is honoured, and only before the horn (State_Get() <= PRE_GAME) — the
 * bots seat at GAME_IN_PROGRESS, so a change after that would arrive too late.
 * The host is only knowable authoritatively on the server, so the panel sends
 * freely and non-host / late events are dropped here.
 *
 * The current config is mirrored into the archer_wars_bot_config net table
 * (single row, key "state") on every change and once at start, so the panel
 * reflects server-confirmed state even if the HUD loads late (net tables are
 * durable state, unlike fire-once events). The row also carries hostPlayerId so
 * the panel can hide itself for non-hosts.
 */
const FFA_SLOTS = 10;
/** Host occupies one FFA slot, so at most FFA_SLOTS - 1 bots can be seated. */
const MAX_BOT_COUNT = FFA_SLOTS - 1;
const BOT_CONFIG_TABLE = "archer_wars_bot_config";
const BOT_CONFIG_KEY = "state";

/**
 * Clamp a host-requested bot count into `[0, min(MAX_BOT_COUNT, maxSlots)]`.
 * Pure so it can be unit-tested without the engine (mirrors difficulty clamping
 * in bots/difficulty.ts#difficultyFromConvar). `maxSlots` is the number of empty
 * FFA slots available when the host submits.
 */
export function clampBotCount(n: number, maxSlots: number): number {
    const ceiling = Math.min(MAX_BOT_COUNT, Math.max(0, Math.floor(maxSlots)));
    const floored = Math.floor(n);
    if (floored < 0) return 0;
    return floored > ceiling ? ceiling : floored;
}

export class BotSelect {
    constructor() {
        CustomGameEventManager.RegisterListener("archer_wars_bot_set_count", (_userId, event) =>
            this.onSetCount(event.PlayerID, event.count),
        );
        CustomGameEventManager.RegisterListener("archer_wars_bot_set_difficulty", (_userId, event) =>
            this.onSetDifficulty(event.PlayerID, event.difficulty),
        );
        CustomGameEventManager.RegisterListener("archer_wars_bot_set_fill", (_userId, event) =>
            this.onSetFill(event.PlayerID, event.enabled),
        );
    }

    private onSetCount(playerId: PlayerID, count: number): void {
        if (!this.authorize(playerId)) return;
        const clamped = clampBotCount(count, this.emptyFfaSlots());
        Convars.SetInt("archer_wars_bot_count", clamped);
        print(`[BOTS] host set bot count = ${clamped} (player ${playerId})`);
        this.publishConfig();
    }

    private onSetDifficulty(playerId: PlayerID, difficulty: number): void {
        if (!this.authorize(playerId)) return;
        const clamped = Math.max(0, Math.min(DIFFICULTY_ORDER.length - 1, Math.floor(difficulty)));
        Convars.SetInt("archer_wars_bot_difficulty", clamped);
        print(`[BOTS] host set difficulty = ${DIFFICULTY_ORDER[clamped]} (player ${playerId})`);
        this.publishConfig();
    }

    private onSetFill(playerId: PlayerID, enabled: boolean | 0 | 1): void {
        if (!this.authorize(playerId)) return;
        // NetworkedData turns the wire boolean into 0|1 server-side, and in Lua
        // `0` is TRUTHY — `enabled ? 1 : 0` wrote 1 for an explicit "off".
        // lib/wireFlags.ts#normalizeFlag handles either form correctly.
        const on = normalizeFlag(enabled);
        Convars.SetInt("archer_wars_fill_bots", on);
        print(`[BOTS] host set fill = ${on} (player ${playerId})`);
        this.publishConfig();
    }

    /**
     * Mirror the current convar-backed config into the net table. Public so
     * GameMode can publish the initial row at start (before any host input).
     */
    public publishConfig(): void {
        const host = this.hostPlayerId();
        const fillOn = fillOnFromConvar();
        CustomNetTables.SetTableValue(BOT_CONFIG_TABLE, BOT_CONFIG_KEY, {
            count: Convars.GetInt("archer_wars_bot_count") ?? -1,
            difficulty: Convars.GetInt("archer_wars_bot_difficulty") ?? 1,
            fill: normalizeFlag(fillOn),
            hostPlayerId: host === undefined ? -1 : host,
        });
    }

    /** Host + pre-horn gate. Non-host events are dropped silently. */
    private authorize(playerId: PlayerID): boolean {
        if (playerId === undefined || playerId === -1) return false;
        if (playerId !== this.hostPlayerId()) return false;
        if (GameRules.State_Get() > GameState.PRE_GAME) {
            GameRules.SendCustomMessage("Bot setup is locked once the match starts.", 0, 0);
            return false;
        }
        return true;
    }

    /** First connected human PlayerID (shared scan: lib/playerSlots.ts). */
    private hostPlayerId(): PlayerID | undefined {
        const seat = firstHumanSeat(
            id => PlayerResource.IsValidPlayerID(id as PlayerID),
            id => PlayerResource.IsFakeClient(id as PlayerID),
        );
        return seat === undefined ? undefined : (seat as PlayerID);
    }

    /** Empty FFA slots = total FFA slots minus currently connected humans. */
    private emptyFfaSlots(): number {
        let humans = 0;
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (PlayerResource.IsFakeClient(playerId)) continue;
            humans++;
        }
        const empty = FFA_SLOTS - humans;
        return empty < 0 ? 0 : empty;
    }
}

/**
 * Fill defaults ON when the convar is missing (process-less contexts) — matches
 * systems/e2eBots.ts#fillBotsEnabled so the mirrored net-table row agrees with
 * the value the engine will actually act on.
 */
function fillOnFromConvar(): boolean {
    const value = Convars.GetInt("archer_wars_fill_bots");
    return value === undefined || value > 0;
}
