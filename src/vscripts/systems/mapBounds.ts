import { clampToArena } from "../lib/arenaManifest";
import { heroForPlayer } from "../lib/heroResolve";
import { MAX_PLAYER_SLOTS } from "../lib/playerSlots";

/**
 * Hard movement leash. The arena's blocking rim lives only in the generated
 * mesh; the live surface is effectively open and only the camera is clamped
 * (2026-07-07). Players walked out to the void edge to camp safely
 * (2026-07-08 playtest). This think snaps any hero past MAX_PLAY_RADIUS back
 * onto the boundary circle — engine-side, independent of GridNav.
 */
const TICK = 0.25;

export class MapBounds {
    constructor() {
        if (!IsServer()) return;
        Timers.CreateTimer(TICK, () => this.tick());
    }

    private tick(): number {
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            // heroForPlayer, not GetSelectedHeroEntity: bots and re-classed
            // players have an ASSIGNED-but-not-SELECTED hero, so the leash
            // no-opped for exactly the units that camp the void (lib/heroResolve.ts).
            const hero = heroForPlayer(playerId);
            if (!hero || hero.IsNull() || !hero.IsAlive()) continue;
            const origin = hero.GetAbsOrigin();
            const clamp = clampToArena([origin.x, origin.y]);
            if (!clamp.clamped) continue;
            hero.Stop();
            FindClearSpaceForUnit(hero, GetGroundPosition(Vector(clamp.x, clamp.y, 0), hero), true);
        }
        return TICK;
    }
}
