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
        // Bots seat as real players (PlayerIDs assigned), so entity_killed
        // credit resolves. SetCustomGameForceHero spawns them all as the
        // default archer; we then exercise the real class-select path by
        // auto-picking a random archer for each fake client.
        SendToServerConsole("dota_bot_populate");
        // DIAGNOSTIC PROBE (remove after root-cause): spawn a plain base hero
        // and a custom hero directly, log entindexes. Discriminates spawn
        // mechanism (both fail) vs custom-hero definition (only custom fails).
        Timers.CreateTimer(4, () => this.spawnProbe());
        // Give the engine a few seconds to seat bots + spawn heroes.
        // Separate timers: class assignment is one-shot; the drive loop
        // reschedules itself by RETURNING think()'s value (1) — swallowing
        // that return runs the loop exactly once.
        Timers.CreateTimer(5, () => this.assignClasses());
        Timers.CreateTimer(6, () => this.think());
    }

    /** DIAGNOSTIC PROBE — remove after root-cause. */
    private spawnProbe(): void {
        const at = Vector(0, 0, 128);
        for (const name of ["npc_dota_hero_windrunner", "npc_dota_hero_windrunner_custom"]) {
            let ent: CDOTA_BaseNPC | undefined;
            let threw = "";
            try {
                ent = CreateUnitByName(name, at, true, undefined, undefined, DotaTeam.GOODGUYS);
            } catch (e) {
                threw = tostring(e);
            }
            if (threw !== "") {
                print(`[PROBE] CreateUnitByName('${name}') THREW: ${threw}`);
            } else {
                const idx = ent ? ent.GetEntityIndex() : -1;
                const real = ent ? ent.IsRealHero() : false;
                print(`[PROBE] CreateUnitByName('${name}') -> entindex=${idx} isRealHero=${real}`);
                if (ent) ent.RemoveSelf();
            }
        }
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
