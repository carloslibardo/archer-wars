/**
 * Tools-only, convar-gated end-to-end bot harness.
 *
 * NEVER active in production: every entry point is guarded by
 * `IsInToolsMode()` AND the `archer_wars_e2e` convar. When engaged it fills
 * the FFA lobby with bot players (real PlayerIDs, so kill credit works),
 * lets `HeroPick` swap them onto archer heroes, then drives them with a
 * simple think loop (homing auto-attack for reliable damage + a periodic
 * `archer_arrow` skillshot to exercise the ability path). This lets the full
 * spawn -> arrow -> kill -> score -> respawn -> win loop run unattended inside
 * a headless smoke test.
 *
 * Convars:
 *   archer_wars_e2e       1 to engage the harness (default 0 = off)
 *   archer_wars_e2e_kills win threshold override for bounded smoke runs
 *                         (default 0 = use the real KILLS_TO_WIN)
 */
import { ClassSelect } from "./classSelect";

const MAX_PLAYER_SLOTS = 24;
const SEARCH_RADIUS = 6000;

export function e2eEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e") ?? 0) > 0;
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

    /** Populate the lobby with bots and begin driving them. Idempotent. */
    public start(): void {
        if (this.started || !e2eEnabled()) return;
        this.started = true;
        print("[E2E] harness engaged — populating bots");
        // Bots seat as real players (PlayerIDs assigned), so entity_killed
        // credit resolves. SetCustomGameForceHero spawns them all as the
        // default archer; we then exercise the real class-select path by
        // auto-picking a random archer for each seated player.
        SendToServerConsole("dota_bot_populate");
        // Give the engine a few seconds to seat bots + spawn heroes.
        // Separate timers: class assignment is one-shot; the drive loop
        // reschedules itself by RETURNING think()'s value (1) — swallowing
        // that return runs the loop exactly once.
        Timers.CreateTimer(5, () => this.assignClasses());
        Timers.CreateTimer(6, () => this.think());
    }

    private assignClasses(): void {
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            if (!PlayerResource.IsValidPlayerID(id)) continue;
            this.classSelect.autoPickRandom(id as PlayerID);
        }
        print("[E2E] classes auto-assigned");
    }

    private think(): number {
        const heroes = this.aliveHeroes();
        print(`[E2E] driving ${heroes.length} archer(s)`);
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

    private aliveHeroes(): CDOTA_BaseNPC_Hero[] {
        const heroes: CDOTA_BaseNPC_Hero[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            if (!PlayerResource.IsValidPlayerID(id)) continue;
            const hero = PlayerResource.GetSelectedHeroEntity(id);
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
