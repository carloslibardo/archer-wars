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
