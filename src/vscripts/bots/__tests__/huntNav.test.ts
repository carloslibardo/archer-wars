import { describe, expect, it } from "vitest";
import { ARENA, clampToArena, zoneAt } from "../../lib/arenaManifest";
import {
  STUCK_WINDOW_SECONDS,
  pursuitDestination,
  rollHuntWaypoint,
  updateProgress,
} from "../huntNav";
import { Vec2, dist, vec } from "../vec";

/** rng that replays a fixed sequence (wraps around). */
function seq(...values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}

const anywhere = () => true;
const nowhere = () => false;
/** Reachability mirroring the flat arena: only past the rim wall is unpathable. */
const arenaPath = (_from: Vec2, to: Vec2): boolean => zoneAt([to.x, to.y]) === "field";

const CENTER = vec(ARENA.center[0], ARENA.center[1]);

describe("rollHuntWaypoint", () => {
  it("re-rolls an unreachable candidate until one is pathable", () => {
    let calls = 0;
    const rejectFirst = () => ++calls > 1;
    // Two attempts, 3 rng values each: bias roll, x, y (full-range boxes).
    const wp = rollHuntWaypoint({
      selfPos: vec(0, 0),
      rng: seq(0.9, 0.9, 0.1, 0.9, 0.1, 0.9),
      canPath: rejectFirst,
      huntRange: 2500,
      preferCenter: false,
    });
    expect(calls).toBe(2); // first roll rejected, second accepted
    expect(wp).toEqual(vec((0.1 * 2 - 1) * 2500, (0.9 * 2 - 1) * 2500));
  });

  it("falls back to a point clamped onto the field, biased toward the center, when every roll is unreachable", () => {
    const self = vec(2800, 100);
    const wp = rollHuntWaypoint({
      selfPos: self,
      rng: seq(0.5),
      canPath: nowhere,
      huntRange: 2500,
      preferCenter: false,
    });
    const expected = clampToArena([self.x * 0.5, self.y * 0.5]);
    expect(wp).toEqual(vec(expected.x, expected.y));
  });

  it("never returns a waypoint outside the flat play box under arena reachability", () => {
    const rng = seq(0.1, 0.3, 0.4, 0.7, 0.55, 0.62, 0.9, 0.05, 0.95);
    for (let i = 0; i < 50; i++) {
      const wp = rollHuntWaypoint({
        selfPos: vec(2800, 0),
        rng,
        canPath: arenaPath,
        huntRange: 2500,
        preferCenter: false,
      });
      expect(zoneAt([wp.x, wp.y])).toBe("field");
    }
  });

  it("heads for the field center when contact-starved and the center is pathable", () => {
    const self = vec(0, 2800);
    const wp = rollHuntWaypoint({
      selfPos: self,
      rng: seq(0.5),
      canPath: anywhere,
      huntRange: 2500,
      preferCenter: true,
    });
    expect(wp).toEqual(CENTER);
  });

  it("falls through to a roam roll when already standing on the center", () => {
    // Distance-to-center is 0 (< MIN_WAYPOINT_DIST), so the preferCenter branch
    // is skipped and the roll below picks a normal roam candidate. First rng
    // call (bias) is 0.9 (>= 0.5) so the roll uses the full huntRange.
    const wp = rollHuntWaypoint({
      selfPos: CENTER,
      rng: seq(0.9, 0.9, 0.1),
      canPath: anywhere,
      huntRange: 2500,
      preferCenter: true,
    });
    expect(wp).toEqual(vec((0.9 * 2 - 1) * 2500, (0.1 * 2 - 1) * 2500));
  });
});

describe("updateProgress (stuck watchdog)", () => {
  it("flags stuck after the window with no ground covered", () => {
    const pos = vec(100, 100);
    let r = updateProgress(undefined, pos, 0);
    expect(r.stuck).toBe(false);
    r = updateProgress(r.tracker, vec(110, 100), 1); // 10u — under threshold
    expect(r.stuck).toBe(false);
    r = updateProgress(r.tracker, vec(115, 100), STUCK_WINDOW_SECONDS + 0.1);
    expect(r.stuck).toBe(true);
  });

  it("real movement resets the window", () => {
    let r = updateProgress(undefined, vec(0, 0), 0);
    r = updateProgress(r.tracker, vec(60, 0), 1.9); // ≥50u → new sample
    expect(r.stuck).toBe(false);
    r = updateProgress(r.tracker, vec(65, 0), 3.5); // only 1.6s into new window
    expect(r.stuck).toBe(false);
    r = updateProgress(r.tracker, vec(70, 0), 4.0); // 2.1s, <50u
    expect(r.stuck).toBe(true);
  });

  it("re-arms after firing so the next destination gets a fresh window", () => {
    let r = updateProgress(undefined, vec(0, 0), 0);
    r = updateProgress(r.tracker, vec(0, 0), 2.1);
    expect(r.stuck).toBe(true);
    r = updateProgress(r.tracker, vec(0, 0), 2.4); // fresh window started at 2.1
    expect(r.stuck).toBe(false);
  });
});

describe("pursuitDestination (last-seen-enemy pursuit)", () => {
  it("chases the sighting directly when pathable", () => {
    const lastSeen = vec(2700, 500);
    expect(pursuitDestination(vec(-2700, 0), lastSeen, anywhere)).toEqual(lastSeen);
  });

  it("clamps back onto the play box when the sighting is past the rim wall", () => {
    const lastSeen = vec(5000, 0); // past the rim wall — unpathable
    const dest = pursuitDestination(vec(2800, 0), lastSeen, arenaPath);
    const expected = clampToArena([lastSeen.x, lastSeen.y]);
    expect(dest).toEqual(vec(expected.x, expected.y));
    expect(zoneAt([dest.x, dest.y])).toBe("field");
  });

  it("returns the sighting as-is when nothing is pathable (watchdog drops it)", () => {
    const lastSeen = vec(0, 0);
    expect(pursuitDestination(vec(2800, 0), lastSeen, nowhere)).toEqual(lastSeen);
  });
});
