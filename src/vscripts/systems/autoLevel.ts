import { plannedAbilityLevels } from "../lib/autoLevelPlan";
import { ALLOWED_ARCHER_HEROES } from "./heroPick";

/**
 * Applies the pure `autoLevelPlan` to real heroes: Archer Wars has no manual
 * skill-point UI, so abilities are auto-upgraded as the hero levels. Without
 * this, every archer ability sits at level 0 and is uncastable (see the
 * in-match leveling design doc).
 *
 * Two triggers, both idempotent (levels only ever raised):
 *  - `npc_spawned` — first spawn and every respawn/class-swap, so a freshly
 *    replaced hero (classSelect resets XP to 0) is immediately usable.
 *  - `dota_player_gained_level` — bumps the newly-earned point live.
 */
export class AutoLevel {
    constructor() {
        if (!IsServer()) return;
        ListenToGameEvent("npc_spawned", event => this.onNpcSpawned(event), undefined);
        ListenToGameEvent("dota_player_gained_level", event => this.onGainedLevel(event), undefined);
    }

    private onNpcSpawned(event: NpcSpawnedEvent): void {
        const unit = EntIndexToHScript(event.entindex) as CDOTA_BaseNPC | undefined;
        if (unit) this.apply(unit);
    }

    private onGainedLevel(event: DotaPlayerGainedLevelEvent): void {
        const hero = EntIndexToHScript(event.hero_entindex) as CDOTA_BaseNPC | undefined;
        if (hero) this.apply(hero);
    }

    /** Raises each ability slot to its planned level for the hero's current level. */
    private apply(hero: CDOTA_BaseNPC): void {
        if (!hero.IsRealHero()) return;
        // Only auto-level our archer heroes; a transient/fallback unit is skipped.
        if (!(ALLOWED_ARCHER_HEROES as readonly string[]).includes(hero.GetUnitName())) return;

        const targets = plannedAbilityLevels(hero.GetLevel());
        for (let slot = 0; slot < targets.length; slot++) {
            const ability = hero.GetAbilityByIndex(slot);
            if (!ability) continue;
            if (ability.GetLevel() < targets[slot]) {
                ability.SetLevel(targets[slot]);
            }
        }
    }
}
