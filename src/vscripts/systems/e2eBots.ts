/**
 * Bot harness with two entry points sharing one driver (the real BotEngine):
 *
 *  - e2e mode (`start()`): tools-only + `archer_wars_e2e` convar. Fills the
 *    lobby and runs the full spawn -> arrow -> kill -> score -> respawn ->
 *    win loop unattended inside a headless smoke test. Uses the
 *    deterministic E2E_SMOKE_PROFILE (max aggression, no dodge/shop/retreat)
 *    so runs stay bounded while still exercising real aim + kit casts.
 *
 *  - fill mode (`startFill()`): real matches. War3-style arena fill — when
 *    the lobby has empty FFA slots (and `archer_wars_fill_bots` is enabled,
 *    default on) bots populate them, driven at the host-selected difficulty
 *    (`archer_wars_bot_difficulty`, or the pre-horn `-difficulty` chat
 *    command). Bots never earn ranked stats (fake clients).
 *
 * The engine ONLY ever drives fake clients — human heroes are never
 * order-driven, in either mode.
 *
 * Convars:
 *   archer_wars_e2e             1 to engage the e2e harness (default 0, tools only)
 *   archer_wars_e2e_kills       win threshold override for bounded smoke runs
 *   archer_wars_fill_bots       1 (default) to fill empty slots in real matches
 *   archer_wars_bot_difficulty  0 easy / 1 medium (default) / 2 hard / 3 unfair
 */
import { BotEngine } from "../bots/botEngine";
import { E2E_SMOKE_PROFILE } from "../bots/difficulty";
import { ClassSelect } from "./classSelect";
import { ShopZone } from "./shopZone";

const MAX_PLAYER_SLOTS = 24;
const FFA_SLOTS = 10;

export function e2eEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e") ?? 0) > 0;
}

function fillBotsEnabled(): boolean {
    // Default ON when the convar is missing (process-less contexts) — the
    // convar exists to switch fill OFF, so absence must not disable it.
    const value = Convars.GetInt("archer_wars_fill_bots");
    return value === undefined || value > 0;
}

/** Real win threshold unless a smaller smoke override is set via convar. */
export function e2eKillTarget(fallback: number): number {
    if (!e2eEnabled()) return fallback;
    const override = Convars.GetInt("archer_wars_e2e_kills") ?? 0;
    return override > 0 ? override : fallback;
}

export class E2EBots {
    private started = false;

    constructor(
        private readonly classSelect: ClassSelect,
        private readonly shopZone: ShopZone,
    ) {}

    /** e2e harness entry (tools + convar). Idempotent. */
    public start(): void {
        if (this.started || !e2eEnabled()) return;
        this.started = true;
        print("[E2E] harness engaged — populating bots");
        this.populateAndDrive();
    }

    /**
     * Real-match arena fill (War3 style): populate bots into empty FFA slots
     * unless disabled. Idempotent with start() — e2e takes precedence.
     */
    public startFill(): void {
        if (this.started) return;
        if (e2eEnabled()) return; // start() owns e2e runs
        if (!fillBotsEnabled()) return;
        if (this.seatedCount() >= FFA_SLOTS) return;
        this.started = true;
        print("[BOTS] filling empty arena slots with bots");
        this.populateAndDrive();
    }

    private populateAndDrive(): void {
        // Bots seat as real players (PlayerIDs assigned), so entity_killed
        // credit resolves. SetCustomGameForceHero spawns them all as the
        // default archer; we then exercise the real class-select path by
        // auto-picking a random archer for each fake client.
        SendToServerConsole("dota_bot_populate");
        // Give the engine a few seconds to seat bots + spawn heroes.
        Timers.CreateTimer(5, () => this.assignClasses());
        Timers.CreateTimer(6, () => this.driveWithEngine());
    }

    private seatedCount(): number {
        let count = 0;
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            if (PlayerResource.IsValidPlayerID(id as PlayerID)) count++;
        }
        return count;
    }

    private assignClasses(): void {
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            // Humans pick their own class via the overlay — only fake
            // clients get an auto-pick.
            if (!PlayerResource.IsFakeClient(playerId)) continue;
            this.classSelect.autoPickRandom(playerId);
        }
        print("[E2E] classes auto-assigned");
    }

    private driveWithEngine(): void {
        const engine = new BotEngine(this.shopZone, e2eEnabled() ? E2E_SMOKE_PROFILE : undefined);
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue; // never drive humans
            engine.addBot(playerId);
        }
        engine.start();
    }
}
