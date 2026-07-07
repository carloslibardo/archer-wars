import { ARENA } from "../lib/arenaManifest";
import { Vec2, dist, vec } from "./vec";

/**
 * HUNT-state navigation over the concentric arena (design spec §FSM states).
 * Pure: the caller injects a `canPath` predicate (GridNav.CanFindPath at the
 * engine boundary), so waypoint selection, stuck detection and last-sighting
 * pursuit are all vitest-tested. Motivation: MoveToPosition to an unpathable
 * point (plateau top, across the moat) silently no-ops — 9 bots stood idle
 * for 6+ minutes with 0 kills in the 2026-07-05 playtest.
 */
export type CanPath = (from: Vec2, to: Vec2) => boolean;

/** Stand clear of the water/cliff edge so the point itself is dry field. */
const RAMP_MARGIN = 150;
const ROLL_ATTEMPTS = 6;
/** A waypoint this close is "already there" — never travel to where we stand. */
const MIN_WAYPOINT_DIST = 300;

/**
 * NOTE: a parallel terrain branch adds rampEntryPoints/rampTopPoints to
 * lib/arenaManifest with these exact signatures. These derive the same
 * points from the existing ARENA export so this branch compiles and tests
 * in isolation; post-merge the orchestrator can re-point the imports.
 */

/** Dry-field mouths of the 5 moat ramps (outer side, where fights funnel). */
export function rampEntryPoints(): Array<{ x: number; y: number }> {
    return rampRing(ARENA.moat.outer + RAMP_MARGIN);
}

/** Plateau-side tops of the 5 ramps (pathable only once graded ramps exist). */
export function rampTopPoints(): Array<{ x: number; y: number }> {
    return rampRing(ARENA.plateau.radius - RAMP_MARGIN);
}

function rampRing(radius: number): Vec2[] {
    const seg = (2 * Math.PI) / ARENA.ramps.count;
    const points: Vec2[] = [];
    for (let i = 0; i < ARENA.ramps.count; i++) {
        points.push(vec(Math.cos(i * seg) * radius, Math.sin(i * seg) * radius));
    }
    return points;
}

function nearestOf(points: Vec2[], to: Vec2): Vec2 {
    let best = points[0];
    for (const p of points) if (dist(p, to) < dist(best, to)) best = p;
    return best;
}

function nearestPathable(points: Vec2[], from: Vec2, canPath: CanPath): Vec2 | undefined {
    const reachable = points.filter(p => canPath(from, p));
    return reachable.length > 0 ? nearestOf(reachable, from) : undefined;
}

export interface HuntRollArgs {
    selfPos: Vec2;
    rng: () => number;
    canPath: CanPath;
    huntRange: number;
    /** No enemy contact for a while → push toward the plateau shop/action. */
    preferPlateau: boolean;
}

/**
 * Picks the next hunt waypoint. Every candidate is reachability-checked;
 * unpathable rolls (plateau, open water) re-roll up to ROLL_ATTEMPTS, then
 * fall back to the nearest ramp mouth — always dry field, and where the
 * center-bound traffic (= the action) funnels through.
 */
export function rollHuntWaypoint(args: HuntRollArgs): Vec2 {
    const { selfPos, rng, canPath, huntRange, preferPlateau } = args;

    if (preferPlateau) {
        const top = nearestOf(rampTopPoints(), selfPos);
        if (dist(selfPos, top) > MIN_WAYPOINT_DIST && canPath(selfPos, top)) return top;
        // Plateau not climbable (yet): camp the nearest reachable ramp mouth.
        const entry = nearestPathable(rampEntryPoints(), selfPos, canPath);
        if (entry && dist(selfPos, entry) > MIN_WAYPOINT_DIST) return entry;
        // Already sitting at the mouth — fall through to a roam roll.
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
    // Nothing rolled clean: head for the nearest reachable ramp mouth that is
    // NOT the one we already stand on — else a bot parked at a mouth re-picks
    // its own feet and never roams (the MIN_WAYPOINT_DIST guard the roll and
    // preferPlateau paths already apply, extended to this fallback). Only when
    // no far mouth is reachable at all do we accept the nearest as a last resort.
    const awayEntries = rampEntryPoints().filter(e => dist(selfPos, e) > MIN_WAYPOINT_DIST);
    return nearestPathable(awayEntries, selfPos, canPath) ?? nearestOf(rampEntryPoints(), selfPos);
}

/**
 * Where to move when chasing a last-seen enemy position: straight at it when
 * pathable, else via the reachable ramp mouth nearest the sighting (enemy is
 * across water / up the plateau). If nothing is pathable the sighting is
 * returned as-is — the stuck watchdog will drop it.
 */
export function pursuitDestination(selfPos: Vec2, lastSeen: Vec2, canPath: CanPath): Vec2 {
    if (canPath(selfPos, lastSeen)) return lastSeen;
    const entries = rampEntryPoints().filter(e => canPath(selfPos, e));
    if (entries.length === 0) return lastSeen;
    return nearestOf(entries, lastSeen);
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
