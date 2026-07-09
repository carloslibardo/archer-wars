import { ARENA, clampToArena } from "../lib/arenaManifest";
import { Vec2, dist, vec } from "./vec";

/**
 * HUNT-state navigation over the flat arena (design spec §FSM states). Pure:
 * the caller injects a `canPath` predicate (GridNav.CanFindPath at the
 * engine boundary), so waypoint selection, stuck detection and last-sighting
 * pursuit are all vitest-tested. Motivation: MoveToPosition to an unpathable
 * point (off the play box, past the rim wall) silently no-ops — 9 bots stood
 * idle for 6+ minutes with 0 kills in the 2026-07-05 playtest.
 */
export type CanPath = (from: Vec2, to: Vec2) => boolean;

const ROLL_ATTEMPTS = 6;
/** A waypoint this close is "already there" — never travel to where we stand. */
const MIN_WAYPOINT_DIST = 300;

const ARENA_CENTER: Vec2 = vec(ARENA.center[0], ARENA.center[1]);

function nearestOf(points: Vec2[], to: Vec2): Vec2 {
    let best = points[0];
    for (const p of points) if (dist(p, to) < dist(best, to)) best = p;
    return best;
}

export interface HuntRollArgs {
    selfPos: Vec2;
    rng: () => number;
    canPath: CanPath;
    huntRange: number;
    /** No enemy contact for a while → push toward the field center (shop + action). */
    preferCenter: boolean;
}

/**
 * Picks the next hunt waypoint. Every candidate is reachability-checked;
 * unpathable rolls (off the flat play box) re-roll up to ROLL_ATTEMPTS, then
 * fall back to a point clamped back onto the field, biased toward the
 * center — where the shop and the action live.
 */
export function rollHuntWaypoint(args: HuntRollArgs): Vec2 {
    const { selfPos, rng, canPath, huntRange, preferCenter } = args;

    if (preferCenter && dist(selfPos, ARENA_CENTER) > MIN_WAYPOINT_DIST && canPath(selfPos, ARENA_CENTER)) {
        return ARENA_CENTER;
    }

    for (let i = 0; i < ROLL_ATTEMPTS; i++) {
        // Half the roams bias hard toward the arena center — the shop ring
        // and the action live there (pure rim roam = 9 bots, 0 kills).
        const range = rng() < 0.5 ? huntRange * 0.4 : huntRange;
        const candidate = vec((rng() * 2 - 1) * range, (rng() * 2 - 1) * range);
        if (dist(selfPos, candidate) > MIN_WAYPOINT_DIST && canPath(selfPos, candidate)) {
            return candidate;
        }
    }
    // Nothing rolled clean (every candidate landed unpathable, e.g. past the
    // rim wall): fall back to a point halfway toward the center, clamped
    // onto the play box — always reachable on a flat map.
    const fallback = clampToArena([selfPos.x * 0.5, selfPos.y * 0.5]);
    return vec(fallback.x, fallback.y);
}

/**
 * Where to move when chasing a last-seen enemy position: straight at it when
 * pathable, else clamped back onto the flat play box (a sighting can only be
 * unpathable by sitting past the rim wall). If still unpathable the sighting
 * is returned as-is — the stuck watchdog will drop it.
 */
export function pursuitDestination(selfPos: Vec2, lastSeen: Vec2, canPath: CanPath): Vec2 {
    if (canPath(selfPos, lastSeen)) return lastSeen;
    const clamped = clampToArena([lastSeen.x, lastSeen.y]);
    const clampedVec = vec(clamped.x, clamped.y);
    if (clamped.clamped && canPath(selfPos, clampedVec)) return clampedVec;
    return lastSeen;
}

// ---- stuck detection ---------------------------------------------------

export const STUCK_MIN_PROGRESS = 50;
export const STUCK_WINDOW_SECONDS = 2;

export interface ProgressTracker {
    pos: Vec2;
    since: number;
}

/**
 * Feed once per think tick while a move destination is active. `stuck` fires
 * when the unit moved < STUCK_MIN_PROGRESS over STUCK_WINDOW_SECONDS — the
 * runtime tell of an unpathable MoveToPosition (or a wall-pinned path).
 */
export function updateProgress(
    tracker: ProgressTracker | undefined,
    pos: Vec2,
    now: number,
): { tracker: ProgressTracker; stuck: boolean } {
    if (!tracker || dist(pos, tracker.pos) >= STUCK_MIN_PROGRESS) {
        return { tracker: { pos, since: now }, stuck: false };
    }
    if (now - tracker.since >= STUCK_WINDOW_SECONDS) {
        return { tracker: { pos, since: now }, stuck: true };
    }
    return { tracker, stuck: false };
}
