/**
 * Attaches modifier_terrain_tracker to every real hero on spawn (first spawn,
 * respawn, and class-swap), so river/high-ground effects apply. Uses
 * npc_spawned + IsRealHero — covers bots, and never touches
 * GetSelectedHeroEntity (nil for fake-client bots).
 */
/**
 * Maps whose geometry actually renders the ARENA rivers/plateau. zoneAt() is
 * pure radius math off lib/arenaManifest — on the flat legacy map it applies
 * an INVISIBLE moat slow across open grass (radius 1900-2500) and phantom
 * high-ground vision at the center, which reads as a movement bug in
 * playtests. Gate the whole system to maps that render the terrain.
 */
const TERRAIN_MAPS = ["archer_wars_gen"];

export class TerrainZones {
    constructor() {
        if (!IsServer()) return;
        if (!TERRAIN_MAPS.includes(GetMapName())) {
            print(`[Terrain] map '${GetMapName()}' has no arena terrain geometry — zone effects disabled`);
            return;
        }
        ListenToGameEvent("npc_spawned", event => this.onSpawn(event), undefined);
    }

    private onSpawn(event: NpcSpawnedEvent): void {
        const unit = EntIndexToHScript(event.entindex) as CDOTA_BaseNPC | undefined;
        if (!unit || !unit.IsRealHero()) return;
        if (!unit.HasModifier("modifier_terrain_tracker")) {
            unit.AddNewModifier(unit, undefined, "modifier_terrain_tracker", {});
        }
    }
}
