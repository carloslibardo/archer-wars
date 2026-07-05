/**
 * Attaches modifier_terrain_tracker to every real hero on spawn (first spawn,
 * respawn, and class-swap), so river/high-ground effects apply. Uses
 * npc_spawned + IsRealHero — covers bots, and never touches
 * GetSelectedHeroEntity (nil for fake-client bots).
 */
export class TerrainZones {
    constructor() {
        if (!IsServer()) return;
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
