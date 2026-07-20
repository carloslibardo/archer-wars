/**
 * Replaces the Plan 1 core loop's forced-single-hero flow with a 4-archer
 * pick (design spec §1: "4 selectable archers"). `GameMode.ts` no longer
 * calls `SetCustomGameForceHero`, so players reach the normal hero-selection
 * screen; this system is the server-side safety net that ensures only the
 * 4 custom archer heroes are actually playable, in case a player picks
 * (or is given) anything else.
 *
 * NOTE: this only *enforces* the restriction after a hero spawns — actually
 * *limiting what's shown* on the hero-selection grid is a Panorama/Custom
 * Game Settings concern (design spec Phase 8) and isn't done here. Tracked
 * in PLAN2-BUILD-TODO.md.
 */
// Each class overrides a BASE hero in place (see npc_heroes_custom.txt) — the
// hero name IS the base name, because override_hero `_custom` names do not
// register as spawnable units (fail ReplaceHeroWith with "unit is invalid").
export const ALLOWED_ARCHER_HEROES = [
    "npc_dota_hero_windrunner", // Assault (default forced hero)
    "npc_dota_hero_mirana", // Sniper
    "npc_dota_hero_drow_ranger", // Shadow
    "npc_dota_hero_clinkz", // Demolitionist
] as const;

/** Tier-locked classes (design spec §3) — allowed to EXIST as heroes; pick
 * gating happens in ClassSelect via Progression. HeroPick's post-spawn net
 * must not force-swap them away. Each is a distinct base hero. */
export const TIER_LOCKED_HERO_LIST = [
    "npc_dota_hero_hoodwink", // Ranger (Bronze)
    "npc_dota_hero_medusa", // Trapper (Gold)
    "npc_dota_hero_sniper", // Deadeye (Diamond)
] as const;

export class HeroPick {
    constructor(private readonly fallbackHero: string = ALLOWED_ARCHER_HEROES[0]) {
        ListenToGameEvent("npc_spawned", event => this.onNpcSpawned(event), undefined);
    }

    private onNpcSpawned(event: NpcSpawnedEvent): void {
        const unit = EntIndexToHScript(event.entindex) as CDOTA_BaseNPC | undefined;
        if (!unit || !unit.IsRealHero()) return;

        const unitName = unit.GetUnitName();
        if (
            (ALLOWED_ARCHER_HEROES as readonly string[]).includes(unitName) ||
            (TIER_LOCKED_HERO_LIST as readonly string[]).includes(unitName)
        ) return;

        const playerId = unit.GetPlayerOwnerID();
        if (playerId === undefined || playerId === -1) return;

        print(`HeroPick: disallowed hero '${unitName}' for player ${playerId}, forcing '${this.fallbackHero}'`);
        // Custom heroes must be runtime-precached per player before the swap —
        // ReplaceHeroWith on an un-precached custom hero fails with
        // "unit ... is invalid" (map-load PrecacheUnitByNameSync is not
        // sufficient; verified live in smokes 8-9, 2026-07-05).
        const fallbackHero = this.fallbackHero;
        PrecacheUnitByNameAsync(fallbackHero, () => {
            // Carry the player's gold across the swap, exactly like a real
            // class pick does (systems/classSelect.ts) — passing 0 here wiped
            // the shop economy of anyone this safety net caught.
            const gold = PlayerResource.GetGold(playerId);
            print(`HeroPick: precached '${fallbackHero}', replacing for player ${playerId}`);
            PlayerResource.ReplaceHeroWith(playerId, fallbackHero, gold, 0);
        }, playerId);

        const player = PlayerResource.GetPlayer(playerId);
        if (player) {
            CustomGameEventManager.Send_ServerToPlayer(player, "archer_wars_hero_pick_denied", {
                disallowedHero: unitName,
                fallbackHero: this.fallbackHero,
            });
        }
    }
}
