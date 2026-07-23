import { ARENA } from "../lib/arenaManifest";
import { fallbackRadii, ringPosition } from "../lib/spawnRing";

/** Inward step per fallback try, and the innermost radius worth trying. */
const FALLBACK_STEP = 400;
const FALLBACK_FLOOR = 1000;

/**
 * Fixed per-team spawn slots on the arena ring (War3 Archer Wars layout).
 *
 * The FFA teams are the 2 stock + 8 custom teams; the Hammer map only ships
 * spawn points for the stock two, so every hero on a custom team spawns at
 * the world origin (0,0) — seen live 2026-07-05: all 9 fill bots piled onto
 * map center (which is also the shop zone) and brawled there all match.
 * Instead of placing 10 spawners in Hammer (map recompile, Windows-only),
 * this system repositions EVERY real hero on spawn — initial spawn, respawn
 * and class-swap (ReplaceHeroWith fires npc_spawned too) — to its team's
 * slot on the ARENA.spawnRadius ring. Deterministic slots double as the
 * respawn point, matching the old game's fixed per-player spawns.
 */
export class SpawnPositions {
    constructor(private readonly ffaTeams: readonly DotaTeam[]) {
        ListenToGameEvent("npc_spawned", event => this.onNpcSpawned(event), undefined);
    }

    private onNpcSpawned(event: NpcSpawnedEvent): void {
        const unit = EntIndexToHScript(event.entindex) as CDOTA_BaseNPC | undefined;
        if (!unit || !unit.IsRealHero()) return;

        const slot = this.ffaTeams.indexOf(unit.GetTeamNumber());
        if (slot < 0) return; // spectator/neutral oddity — leave it alone

        // Walk the slot's radius inward until GridNav can path from it to the
        // arena center. Slot 0 (due east) at the full ring radius lands in a
        // sealed tree pocket: the hero could cast but never move — every order
        // no-oped for a whole match (star-POV run, 2026-07-14). A spawn the
        // hero can't leave is worse than a slightly inboard one.
        //
        // Endpoints are ground-snapped: a literal z=0 on this z=128 field made
        // CanFindPath answer `false` on paths the engine could actually walk —
        // proven by the e2e terrain probe (systems/e2eBots.ts), which read
        // `path field->center = false` with z=0 endpoints on a map bots were
        // visibly crossing and only reported true once snapped to ground. This
        // fallback ran the same z=0 query, so it inherited the same false
        // negatives; GetGroundPosition removes that source.
        //
        // NOTE: z was only ONE false-negative source. This map also fails to
        // load `scripts/nav_hulls.vdata_c` (packed in pak01, none shipped), so
        // CanFindPath still declines long cross-field queries — the 2026-07-23
        // movement probe crossed the field while all four CanFindPath spokes
        // read false. Until nav is fixed this loop can fall through with no
        // radius validated, leaving the slot at the outer ring; the
        // FindClearSpaceForUnit below still lifts a hero out of tree overlap,
        // but a nav-independent sealed-pocket check is the real fix (follow-up).
        const center = GetGroundPosition(Vector(ARENA.center[0], ARENA.center[1], 0), undefined);
        let [x, y] = ringPosition(ARENA.center, ARENA.spawnRadius, slot, this.ffaTeams.length);
        for (const radius of fallbackRadii(ARENA.spawnRadius, FALLBACK_STEP, FALLBACK_FLOOR)) {
            const [fx, fy] = ringPosition(ARENA.center, radius, slot, this.ffaTeams.length);
            if (GridNav.CanFindPath(GetGroundPosition(Vector(fx, fy, 0), undefined), center)) {
                if (radius !== ARENA.spawnRadius) print(`[SPAWN] slot ${slot} fell back to radius ${radius} (outer ring unreachable)`);
                [x, y] = [fx, fy];
                break;
            }
        }
        // Next frame: ReplaceHeroWith/CreateHeroForPlayer finish positioning
        // after npc_spawned fires — teleporting synchronously gets overridden.
        Timers.CreateTimer(0.03, () => {
            if (unit.IsNull() || !unit.IsAlive()) return;
            FindClearSpaceForUnit(unit, GetGroundPosition(Vector(x, y, 0), unit), true);
            unit.Stop();
        });
    }
}
