import { ARENA } from "../lib/arenaManifest";

/**
 * Attaches modifier_terrain_tracker to every real hero on spawn (first spawn,
 * respawn, and class-swap), so river/high-ground effects apply. Uses
 * npc_spawned + IsRealHero — covers bots, and never touches
 * GetSelectedHeroEntity (nil for fake-client bots).
 */
/**
 * Zone effects engage only when the loaded map actually renders the arena
 * geometry — on a flat map, zoneAt()'s radius math would apply an INVISIBLE
 * moat slow across open grass and phantom high-ground vision at the center,
 * which reads as a movement bug in playtests.
 *
 * Detection is a runtime ground-height probe, not a map-name list: compiled
 * vpks are VM-built and never committed, so the same map name can be the
 * legacy flat build on one machine and the terrain build on another. The
 * court is flat by design (GridNav rejects level transitions), so the probe
 * samples the WALL ring off-ramp (angle 180°, mid band — level 2, ~256u
 * above the field); a wall-vs-field delta of half a level is unambiguous.
 */
const WALL_MIN_DELTA = 64;
/** Wall sample: off-ramp angle (180° is between ramps 2 and 3), mid band. */
const WALL_PROBE_X = -(ARENA.plateau.radius + ARENA.plateau.cliffBand / 2);
/** Field sample radius: past the moat (2500), short of the rim (3200). */
const FIELD_PROBE_R = (ARENA.moat.outer + ARENA.rim.inner) / 2;

function arenaGeometryPresent(): boolean {
    const wallH = GetGroundHeight(Vector(WALL_PROBE_X, 0, 0), undefined);
    const fieldH = GetGroundHeight(Vector(FIELD_PROBE_R, 0, 0), undefined);
    const delta = wallH - fieldH;
    print(`[Terrain] geometry probe: wall=${wallH} field=${fieldH} delta=${delta}`);
    return delta >= WALL_MIN_DELTA;
}

export class TerrainZones {
    private geometryChecked = false;
    private zonesActive = false;

    constructor() {
        if (!IsServer()) return;
        ListenToGameEvent("npc_spawned", event => this.onSpawn(event), undefined);
    }

    private onSpawn(event: NpcSpawnedEvent): void {
        // Probe lazily on the first spawn — the world is guaranteed loaded
        // here, unlike at constructor time during addon activation.
        if (!this.geometryChecked) {
            this.geometryChecked = true;
            this.zonesActive = arenaGeometryPresent();
            print(
                this.zonesActive
                    ? "[Terrain] arena geometry detected — zone effects enabled"
                    : `[Terrain] map '${GetMapName()}' renders no arena geometry — zone effects disabled`,
            );
        }
        if (!this.zonesActive) return;
        const unit = EntIndexToHScript(event.entindex) as CDOTA_BaseNPC | undefined;
        if (!unit || !unit.IsRealHero()) return;
        if (!unit.HasModifier("modifier_terrain_tracker")) {
            unit.AddNewModifier(unit, undefined, "modifier_terrain_tracker", {});
        }
    }
}
