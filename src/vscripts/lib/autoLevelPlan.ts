/**
 * Pure auto-level plan for the 6-slot archer kit (see the in-match leveling
 * design doc). Archer Wars uses no manual skill-point UI: as a hero gains
 * levels, its abilities auto-upgrade on a fixed priority so every skill is
 * usable from the first spawn (a level-0 ability is uncastable in Dota).
 *
 * Slots are the hero's ability indices 0..5 = Q basic arrow, W signature,
 * E Locate, D Fade, F Scout Bird/Detonate, R ult. This module is engine-free
 * so the priority→per-slot-level mapping is directly unit-testable;
 * `systems/autoLevel.ts` is the engine-facing caller.
 */

/** Max level per slot [Q, W, E, D, F, R]; sums to 13 points for a full build. */
export const SLOT_MAX_LEVELS: readonly number[] = [4, 4, 1, 1, 1, 2];

/**
 * Slot to upgrade at each hero level (1-indexed → this array is 0-indexed).
 *
 * 2026-07-08 (R10, Carlos): "start with Q and the others need to be upgraded by
 * each level" — real progression, NOT all-skills-from-spawn. So the first six
 * levels unlock one new slot each in kit order (Q → W → E → D → F → R, ult last
 * at level 6), and the remaining seven points strengthen Q/W (to 4) and the ult
 * (to 2). A slot the plan hasn't reached yet stays level 0 — it renders dark
 * with no hotkey, which is the intended "not unlocked yet" state (this reverses
 * the R9 level-1 floor, which was masking a stuck-progression bug that is now
 * fixed: autoLevel re-applies on `dota_player_gained_level` and kill XP flows).
 *
 * Length 13 = points needed to max the whole kit.
 * Per-slot tally: Q@[0,6,8,11]=4, W@[1,7,9,12]=4, E@[2]=1, D@[3]=1, F@[4]=1, R@[5,10]=2.
 */
export const SLOT_PRIORITY: readonly number[] = [0, 1, 2, 3, 4, 5, 0, 1, 0, 1, 5, 0, 1];

/**
 * Target level of each of the 6 slots when the hero is `heroLevel`.
 * Walks the priority sequence for the first `heroLevel` points and tallies how
 * many landed on each slot, clamped to that slot's max. Never decreases a slot
 * (levels only go up), so callers can apply the result idempotently. At hero
 * level 1 only Q (slot 0) is leveled; every other slot unlocks on a later level.
 */
export function plannedAbilityLevels(
    heroLevel: number,
    priority: readonly number[] = SLOT_PRIORITY,
    maxLevels: readonly number[] = SLOT_MAX_LEVELS,
): number[] {
    const targets = [0, 0, 0, 0, 0, 0];
    const points = Math.max(0, Math.min(heroLevel, priority.length));
    for (let i = 0; i < points; i++) {
        const slot = priority[i];
        if (targets[slot] < maxLevels[slot]) {
            targets[slot] += 1;
        }
    }
    return targets;
}
