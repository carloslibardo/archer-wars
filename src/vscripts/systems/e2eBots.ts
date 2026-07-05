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
import { ClassSelect } from "./classSelect";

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

/** Real win threshold unless a smaller smoke override is set via convar. */
export function e2eKillTarget(fallback: number): number {
    if (!e2eEnabled()) return fallback;
    const override = Convars.GetInt("archer_wars_e2e_kills") ?? 0;
    return override > 0 ? override : fallback;
}

export class E2EBots {
    private started = false;

    constructor(private readonly classSelect: ClassSelect) {}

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
        // Seat fake clients into the empty FFA slots. We use
        // `dota_create_fake_clients`, NOT `dota_bot_populate`: the latter spins
        // up Dota's lane-bot AI + nav pathing, which hard-crashes the tools
        // client in this laneless 10-team FFA map (verified live 2026-07-05 —
        // process exits mid-frame at GAME_IN_PROGRESS with no Lua traceback).
        // Fake clients skip all bot AI: they seat as real PlayerIDs (so
        // entity_killed credit resolves), SetCustomGameForceHero spawns them
        // all as the default archer, and OUR think() loop below drives them —
        // no engine bot AI is ever involved. We then exercise the real
        // class-select path by auto-picking a random archer for each.
        SendToServerConsole("dota_create_fake_clients");
        // Give the engine a few seconds to seat bots + spawn heroes.
        // Separate timers: class assignment is one-shot; the drive loop
        // reschedules itself by RETURNING think()'s value (1) — swallowing
        // that return runs the loop exactly once.
        Timers.CreateTimer(5, () => this.assignClasses());
        Timers.CreateTimer(6, () => this.think());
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
            const hero = PlayerResource.GetSelectedHeroEntity(playerId);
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
