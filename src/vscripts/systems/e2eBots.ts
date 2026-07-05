/**
 * Bot harness with two entry points sharing one driver:
 *
 *  - e2e mode (`start()`): tools-only + `archer_wars_e2e` convar. Fills the
 *    lobby and lets the full spawn -> arrow -> kill -> score -> respawn -> win
 *    loop run unattended inside a headless smoke test.
 *
 *  - fill mode (`startFill()`): real matches. War3-style arena fill — when the
 *    lobby has empty FFA slots (and `archer_wars_fill_bots` is enabled,
 *    default on) bots populate them so a solo/duo lobby still gets a live
 *    arena. Bots never earn ranked stats (they are fake clients — the
 *    progression report only collects humans) and a 1-human match is
 *    unranked by the backend gate anyway.
 *
 * The think loop ONLY ever drives fake clients — human heroes are never
 * order-driven, in either mode.
 *
 * Convars:
 *   archer_wars_e2e        1 to engage the e2e harness (default 0, tools only)
 *   archer_wars_e2e_kills  win threshold override for bounded smoke runs
 *                          (default 0 = use the real KILLS_TO_WIN)
 *   archer_wars_fill_bots  1 (default) to fill empty slots with bots in real
 *                          matches; 0 disables
 */
import { heroForPlayer } from "../lib/heroResolve";
import { ClassSelect } from "./classSelect";
import { ShopZone } from "./shopZone";
import { BotEngine } from "../bots/botEngine";

const MAX_PLAYER_SLOTS = 24;
const FFA_SLOTS = 10;
const SEARCH_RADIUS = 6000;

export function e2eEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e") ?? 0) > 0;
}

function fillBotsEnabled(): boolean {
    // Default ON when the convar is missing (process-less contexts) — the
    // convar exists to switch fill OFF, so absence must not disable it.
    const value = Convars.GetInt("archer_wars_fill_bots");
    return value === undefined || value > 0;
}

/**
 * Host-chosen bot count from `archer_wars_bot_count` (set pre-horn by the
 * bot-selection panel / systems/botSelect.ts). `-1` (default, or missing
 * convar) means "fill every empty FFA slot" — the legacy behaviour. `0` means
 * seat no bots; `N` means seat exactly N.
 */
function chosenBotCount(): number {
    const value = Convars.GetInt("archer_wars_bot_count");
    return value === undefined ? -1 : value;
}

/** Real win threshold unless a smaller smoke override is set via convar. */
export function e2eKillTarget(fallback: number): number {
    if (!e2eEnabled()) return fallback;
    const override = Convars.GetInt("archer_wars_e2e_kills") ?? 0;
    return override > 0 ? override : fallback;
}

export class E2EBots {
    private seated = false;
    private started = false;
    // Fill-mode cap on how many fake clients get a class + engine driver.
    // -1 = every empty slot (e2e harness + the "fill all" default). Set from
    // the host-chosen `archer_wars_bot_count` convar in startFill().
    private botLimit = -1;

    constructor(
        private readonly classSelect: ClassSelect,
        private readonly shopZone: ShopZone,
    ) {}

    /**
     * Seat fake clients EARLY — during CUSTOM_GAME_SETUP, before hero
     * selection. This timing is essential: SetCustomGameForceHero only
     * assigns a hero to players that are present when hero-selection runs.
     * Fake clients seated later (at GAME_IN_PROGRESS) never get a hero —
     * CreateHeroForPlayer on them is rejected by the engine ("PR:SetSelectedHero
     * called with bogus player id N, ignoring", verified live 2026-07-05),
     * leaving the driver with 0 archers for the whole match. Seating during
     * setup routes every bot through the normal force-hero path instead.
     *
     * Uses `dota_create_fake_clients`, NOT `dota_bot_populate`: the latter
     * spins up Dota's lane-bot AI + nav pathing, which hard-crashes the tools
     * client in this laneless 10-team FFA map (process exits mid-frame at
     * GAME_IN_PROGRESS, no Lua traceback). Fake clients skip all bot AI; our
     * own driver moves them once the match is live.
     */
    public seatEarly(): void {
        if (this.seated) return;
        const wantE2E = e2eEnabled();
        const wantFill = !wantE2E && fillBotsEnabled() && this.seatedCount() < FFA_SLOTS;
        if (!wantE2E && !wantFill) return;
        this.seated = true;
        print(wantE2E ? "[E2E] seating fake clients during setup" : "[BOTS] seating fill bots during setup");
        SendToServerConsole("dota_create_fake_clients");
    }

    /**
     * e2e driver (GAME_IN_PROGRESS). Bots already carry force-hero'd heroes
     * from seatEarly(); here we auto-pick a class for each fake client, then
     * drive the simple homing loop — the VM-verified path that reliably
     * reaches a win in the headless smoke without engaging any engine bot AI.
     */
    public start(): void {
        if (this.started || !e2eEnabled()) return;
        this.started = true;
        print("[E2E] harness engaged — driving bots");
        Timers.CreateTimer(1, () => this.assignClasses());
        Timers.CreateTimer(2, () => this.think());
    }

    /**
     * Real-match arena fill (War3 style): drive the bots seated during setup
     * with the real BotEngine (difficulty-aware FSM + dodge + kits).
     * Idempotent with start() — e2e takes precedence.
     */
    public startFill(): void {
        if (this.started) return;
        if (e2eEnabled()) return; // start() owns e2e runs
        if (!this.seated) return; // nothing seated during setup → nothing to drive
        this.started = true;
        // Host-chosen count caps how many of the already-seated fake clients we
        // class + drive. Bots are seated en masse during CUSTOM_GAME_SETUP (see
        // seatEarly — late CreateHeroForPlayer is rejected), which is BEFORE the
        // host's bot-setup panel is shown, so the panel choice can only limit
        // driving, not seating. -1 (default) drives every seated bot; N drives
        // the first N (surplus fake clients stay idle at spawn — known
        // limitation, tracked for a follow-up kick pass).
        this.botLimit = chosenBotCount();
        print(`[BOTS] driving ${this.botLimit < 0 ? "all" : this.botLimit} arena-fill bot(s)`);
        Timers.CreateTimer(1, () => this.assignClasses());
        Timers.CreateTimer(2, () => this.driveWithEngine());
    }

    /**
     * Fake-client PlayerIDs to class + drive, capped to the host-chosen fill
     * limit. `botLimit < 0` (e2e harness + the "fill all" default) returns every
     * fake client; a non-negative limit keeps only the first N so the host gets
     * the bot count they asked for. Humans are always skipped — the think /
     * engine loops never drive a human hero.
     */
    private botsToDrive(): PlayerID[] {
        const ids: PlayerID[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue; // never drive humans
            ids.push(playerId);
            if (this.botLimit >= 0 && ids.length >= this.botLimit) break;
        }
        return ids;
    }

    /** Real-match driver: one BotEngine agent per seated fake client. */
    private driveWithEngine(): void {
        const engine = new BotEngine(this.shopZone);
        for (const playerId of this.botsToDrive()) {
            engine.addBot(playerId);
        }
        engine.start();
    }

    private seatedCount(): number {
        let count = 0;
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            if (PlayerResource.IsValidPlayerID(id as PlayerID)) count++;
        }
        return count;
    }

    private assignClasses(): void {
        // Only the fake clients we intend to keep (botsToDrive) get a class;
        // humans pick their own via the overlay. In fill mode this caps the
        // auto-picks at the host-chosen count so surplus slots are not driven.
        for (const playerId of this.botsToDrive()) {
            this.classSelect.autoPickRandom(playerId);
        }
        print("[E2E] classes auto-assigned");
    }

    private think(): number {
        const heroes = this.aliveBotHeroes();
        if (e2eEnabled()) print(`[E2E] driving ${heroes.length} archer(s)`);
        for (const hero of heroes) {
            const enemy = this.nearestEnemy(hero);
            if (!enemy) continue;
            // Reliable damage: homing auto-attack drives the kill loop even
            // when skillshots miss a moving target.
            hero.MoveToTargetToAttack(enemy);
            // Exercise the real skillshot code path when it is off cooldown.
            const arrow = hero.FindAbilityByName("archer_arrow");
            if (arrow && arrow.IsFullyCastable()) {
                hero.CastAbilityOnPosition(enemy.GetAbsOrigin(), arrow, hero.GetPlayerOwnerID());
            }
        }
        return 1; // re-drive every second
    }

    /** Alive heroes owned by FAKE CLIENTS only — never drive a human's hero. */
    private aliveBotHeroes(): CDOTA_BaseNPC_Hero[] {
        const heroes: CDOTA_BaseNPC_Hero[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue;
            // heroForPlayer, NOT GetSelectedHeroEntity: bots get their hero from
            // CreateHeroForPlayer (assigned, not selected) — see lib/heroResolve.
            const hero = heroForPlayer(playerId);
            if (hero && hero.IsAlive()) heroes.push(hero);
        }
        return heroes;
    }

    private nearestEnemy(hero: CDOTA_BaseNPC): CDOTA_BaseNPC | undefined {
        const found = FindUnitsInRadius(
            hero.GetTeamNumber(),
            hero.GetAbsOrigin(),
            undefined,
            SEARCH_RADIUS,
            UnitTargetTeam.ENEMY,
            UnitTargetType.HERO,
            UnitTargetFlags.NONE,
            FindOrder.CLOSEST,
            false,
        );
        for (const unit of found) {
            if (unit.IsAlive() && unit.GetPlayerOwnerID() !== hero.GetPlayerOwnerID()) return unit;
        }
        return undefined;
    }
}
