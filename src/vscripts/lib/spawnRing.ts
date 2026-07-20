/**
 * Evenly spaced spawn slots on a ring around the arena center — the War3
 * Archer Wars layout (each player owns a fixed rim spawn, fights converge
 * inward). Slot 0 is due east; slots advance counter-clockwise.
 *
 * Pure and engine-free so vitest covers it; systems/spawnPositions.ts feeds
 * in the ARENA manifest center/spawnRadius and a team's slot index.
 */
export function ringPosition(
    center: readonly [number, number],
    radius: number,
    slot: number,
    slots: number,
): [number, number] {
    const angle = (2 * Math.PI * slot) / slots;
    return [center[0] + radius * Math.cos(angle), center[1] + radius * Math.sin(angle)];
}

/**
 * Radii to try for a spawn slot, outermost first: the full ring radius, then
 * inward steps down to `floor`. systems/spawnPositions.ts walks these until
 * GridNav can path from the slot to the arena center — the 2026-07-14 star-POV
 * run proved slot 0 (due east, radius 3800) lands in a sealed tree pocket the
 * hero can never walk out of (casts worked, every move order no-oped, 0 kills).
 */
export function fallbackRadii(radius: number, step: number, floor: number): number[] {
    const radii: number[] = [];
    for (let r = radius; r > floor; r -= step) radii.push(r);
    radii.push(floor);
    return radii;
}
