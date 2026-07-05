import { DIFFICULTY_ORDER, parseDifficultyCommand } from "../bots/difficulty";

/**
 * War3-style host command: "-difficulty easy|medium|hard|unfair" in all-chat
 * before the horn sets `archer_wars_bot_difficulty`. Bots read the convar
 * when the engine seats them at GAME_IN_PROGRESS, so pre-horn is exactly the
 * window where the command can still take effect. Host = first connected
 * human (design spec §Difficulty model).
 */
const MAX_PLAYER_SLOTS = 24;

export class DifficultyChat {
    constructor() {
        ListenToGameEvent("player_chat", event => this.onChat(event), undefined);
    }

    private onChat(event: PlayerChatEvent): void {
        const tier = parseDifficultyCommand(event.text);
        if (!tier) return;
        if (GameRules.State_Get() > GameState.PRE_GAME) {
            GameRules.SendCustomMessage("Bot difficulty can only be changed before the horn.", 0, 0);
            return;
        }
        if (event.playerid !== this.hostPlayerId()) return;
        Convars.SetInt("archer_wars_bot_difficulty", DIFFICULTY_ORDER.indexOf(tier));
        GameRules.SendCustomMessage(`Bot difficulty set to ${tier}.`, 0, 0);
        print(`[BOTS] difficulty set to ${tier} by host (player ${event.playerid})`);
    }

    /** First connected human PlayerID. */
    private hostPlayerId(): PlayerID | undefined {
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (PlayerResource.IsFakeClient(playerId)) continue;
            return playerId;
        }
        return undefined;
    }
}
