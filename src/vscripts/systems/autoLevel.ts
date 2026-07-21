import { plannedAbilityLevels } from "../lib/autoLevelPlan";
import { isInheritedAbility } from "../lib/inheritedAbilities";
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

        this.stripInherited(hero);

        const targets = plannedAbilityLevels(hero.GetLevel());
        for (let slot = 0; slot < targets.length; slot++) {
            const ability = hero.GetAbilityByIndex(slot);
            if (!ability) continue;
            if (ability.GetLevel() < targets[slot]) {
                ability.SetLevel(targets[slot]);
            }
        }
    }

    /**
     * Removes base-hero powers the in-place override left behind.
     *
     * `Ability1..Ability6` in the custom KV replace the base hero's six spell
     * slots and nothing more, so a base hero's INNATE survives at level 1 and
     * stays castable — the 2026-07-20 VM ability-slot dump caught Assault
     * holding `windrunner_tailwind` and Demolitionist holding
     * `clinkz_infernal_shred`, both live, on classes the design says are
     * skillshot-only. Talents and the stock map abilities are left in place;
     * see `lib/inheritedAbilities.ts` for why each is safe.
     *
     * Runs on every spawn (so it also covers respawns and class swaps, which
     * rebuild the ability list) and is idempotent — a removed ability is
     * simply absent on the next pass.
     */
    private stripInherited(hero: CDOTA_BaseNPC): void {
        // Sweep the full slot range, not just the six archer slots: the
        // inherited entries sit ABOVE them (the innates landed at index 6).
        for (let slot = 0; slot < 24; slot++) {
            const ability = hero.GetAbilityByIndex(slot);
            if (!ability) continue;
            const name = ability.GetAbilityName();
            if (!isInheritedAbility(name)) continue;
            print(`[AutoLevel] stripping inherited ability ${name} from ${hero.GetUnitName()}`);
            hero.RemoveAbility(name);
        }
    }
}
