import { ARENA } from "../lib/arenaManifest";
import type { Vec2 } from "../lib/arenaManifest";
import { fallbackRadii, ringPosition } from "../lib/spawnRing";
import { firstClearSpawn, spawnCandidates } from "../lib/spawnClearance";

/** Inward step per fallback try, and the innermost radius worth trying. */
const FALLBACK_STEP = 400;
const FALLBACK_FLOOR = 1000;

// Escape-corridor tuning (issue #32). The spawn ring (3800) sits inside the
// field forest belt (~3120..4180); a slot is accepted only if a hero can walk
// its radial inward to the open annulus. ESCAPE_RADIUS 2600 lands between the
// inner ruin ring (1800, max ruin radius 280 -> reaches ~2080) and the belt
// inner edge (3120) — open ground for every slot. STEP/LATERAL sample a lane
// wide enough to sidestep a lone tree; PAD is the per-point tree keep-out.
const ESCAPE_RADIUS = 2600;
const CORRIDOR_STEP = 96;
const CORRIDOR_LATERAL = 140;
const TREE_PAD = 96;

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

        // Walk the slot's radius inward until the hero can WALK its radial out
        // to the open field. Slot 0 (due east) at the full ring radius lands in
        // a sealed tree pocket: the hero could cast but never move — every order
        // no-oped for a whole match (star-POV run, 2026-07-14). A spawn the hero
        // can't leave is worse than a slightly inboard one.
        //
        // The old guard used GridNav.CanFindPath to reach center, but this map
        // fails to load `scripts/nav_hulls.vdata_c` (packed in pak01, none
        // shipped), so CanFindPath declines every non-trivial query — proven by
        // the 2026-07-23 movement probe (systems/e2eBots.ts), which crossed the
        // field while all four CanFindPath spokes read false. That made the loop
        // inert: it fell through, leaving the slot at the outer ring (#28/#32).
        //
        // Nav-independent replacement (#32): sample the slot's inward escape
        // corridor and accept the first radius whose lane is tree-clear, using
        // GridNav.IsNearbyTree + IsTraversable (tree registration + the 64u base
        // grid, neither of which needs the missing nav_hulls). The clearance
        // geometry is pure (lib/spawnClearance.ts, vitest-covered); this glue
        // only supplies the ground-snapped predicate. If nothing clears we keep
        // the outer slot and let FindClearSpaceForUnit lift the hero out.
        const clearAt = (p: Vec2): boolean => {
            const g = GetGroundPosition(Vector(p[0], p[1], 0), undefined);
            return GridNav.IsTraversable(g) && !GridNav.IsNearbyTree(g, TREE_PAD, true);
        };
        const radii = fallbackRadii(ARENA.spawnRadius, FALLBACK_STEP, FALLBACK_FLOOR);
        const candidates = spawnCandidates(ARENA.center, radii, slot, this.ffaTeams.length, ESCAPE_RADIUS);
        const chosen = firstClearSpawn(candidates, CORRIDOR_STEP, CORRIDOR_LATERAL, clearAt);
        let [x, y] = ringPosition(ARENA.center, ARENA.spawnRadius, slot, this.ffaTeams.length);
        if (chosen) {
            if (chosen.radius !== ARENA.spawnRadius) print(`[SPAWN] slot ${slot} fell back to radius ${chosen.radius} (outer ring corridor blocked)`);
            [x, y] = chosen.pos;
        } else {
            print(`[SPAWN] slot ${slot} no clear corridor at any radius; keeping outer ring for FindClearSpace rescue`);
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
