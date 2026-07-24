import { ringPosition } from "./spawnRing";
import type { Vec2 } from "./arenaManifest";

/**
 * Nav-independent spawn-slot clearance (issue #32).
 *
 * The spawn ring (radius 3800) sits INSIDE the field forest belt (trees.py tag
 * 0, radial band ~3120..4180), so a freshly-placed hero can land walled in by
 * trees. The old guard walked the slot inward until `GridNav.CanFindPath`
 * reached center — but this map fails to load `scripts/nav_hulls.vdata_c`, so
 * CanFindPath declines every non-trivial query and the guard was inert (fell
 * through, left the hero in the belt). See #28/#31 for the proof.
 *
 * This module replaces the CanFindPath dependency with pure geometry the
 * engine glue feeds a base-grid predicate (`GridNav.IsNearbyTree` /
 * `IsTraversable` — tree registration + the 64u grid, neither of which needs
 * the per-hull nav grids). It is engine-free so vitest covers the decision
 * logic on Mac; systems/spawnPositions.ts supplies the predicate.
 */

/** Point on `slot`'s radial at `radius` from `center`. */
function slotAt(center: Vec2, radius: number, slot: number, slots: number): Vec2 {
    return ringPosition(center, radius, slot, slots);
}

export interface SpawnCandidate {
    /** Ring radius this candidate spawns at. */
    readonly radius: number;
    /** Spawn position on the slot's radial. */
    readonly pos: Vec2;
    /** Inward escape target (same radial, at the escape radius, or `pos` once
     * the slot already sits inside the escape radius). */
    readonly target: Vec2;
}

/**
 * Spawn candidates for one slot, outermost first: each ring radius from
 * `radii` paired with its inward escape target (the same radial at
 * `escapeRadius`; clamped to the slot's own radius so an already-inside slot
 * gets an empty corridor and passes trivially).
 */
export function spawnCandidates(
    center: Vec2,
    radii: readonly number[],
    slot: number,
    slots: number,
    escapeRadius: number,
): SpawnCandidate[] {
    return radii.map(radius => ({
        radius,
        pos: slotAt(center, radius, slot, slots),
        target: slotAt(center, Math.min(escapeRadius, radius), slot, slots),
    }));
}

/**
 * The inward escape corridor from `from` to `to`, sampled as lateral GROUPS.
 * Each group is `[on-line, left, right]` (perpendicular offset `lateral`): the
 * engine paths AROUND a lone tree, so a group counts clear when ANY member is
 * clear — only a group blocked on all three is a genuine wall. Returns [] when
 * the endpoints coincide (already escaped → nothing to cross).
 */
export function corridorLanes(from: Vec2, to: Vec2, step: number, lateral: number): Vec2[][] {
    const dx = to[0] - from[0];
    const dy = to[1] - from[1];
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len < 1e-6) return [];
    const ux = dx / len;
    const uy = dy / len;
    const px = -uy; // unit perpendicular
    const py = ux;
    const n = Math.max(1, Math.ceil(len / step));
    const lanes: Vec2[][] = [];
    for (let i = 1; i <= n; i++) {
        const t = (len * i) / n;
        const cx = from[0] + ux * t;
        const cy = from[1] + uy * t;
        lanes.push([
            [cx, cy],
            [cx + px * lateral, cy + py * lateral],
            [cx - px * lateral, cy - py * lateral],
        ]);
    }
    return lanes;
}

/**
 * First candidate whose escape corridor is fully clear, outermost first.
 * `isClear(point)` is the engine tree/blocker predicate; a lateral group clears
 * when any point clears, a candidate when every group clears. Returns undefined
 * when nothing clears — the caller keeps the outer slot and lets
 * FindClearSpaceForUnit lift the hero out of direct tree overlap.
 */
export function firstClearSpawn(
    candidates: readonly SpawnCandidate[],
    step: number,
    lateral: number,
    isClear: (p: Vec2) => boolean,
): SpawnCandidate | undefined {
    for (const c of candidates) {
        const lanes = corridorLanes(c.pos, c.target, step, lateral);
        if (lanes.every(group => group.some(isClear))) return c;
    }
    return undefined;
}
