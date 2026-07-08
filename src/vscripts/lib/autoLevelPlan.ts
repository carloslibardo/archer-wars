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
 * Offense-first: Q/W interleaved and maxed by hero level 9, ult at 6 and 11,
 * utility (F/D/E) last. Length 13 = points needed to max the whole kit.
 */
export const SLOT_PRIORITY: readonly number[] = [0, 1, 0, 1, 0, 5, 0, 1, 1, 4, 5, 3, 2];

/**
 * Target level of each of the 6 slots when the hero is `heroLevel`.
 * Walks the priority sequence for the first `heroLevel` points and tallies how
 * many landed on each slot, clamped to that slot's max. Never decreases a slot
 * (levels only go up), so callers can apply the result idempotently.
 */
/**
 * Level-1 floor: every non-ult slot is castable from the first spawn, like
 * the original W3 Archer Wars. Without it, level-0 abilities render dark
 * with no hotkey label (2026-07-08 playtest: "hotkeys not appearing") and
 * the HUD's "Locate: Ready" bar lies about an uncastable skill.
 */
const SLOT_BASELINE: readonly number[] = [1, 1, 1, 1, 1, 0];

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
    if (heroLevel >= 1) {
        for (let slot = 0; slot < targets.length; slot++) {
            targets[slot] = Math.max(targets[slot], Math.min(SLOT_BASELINE[slot], maxLevels[slot]));
        }
    }
    return targets;
}
