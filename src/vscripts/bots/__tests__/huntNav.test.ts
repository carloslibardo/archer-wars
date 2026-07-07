import { describe, expect, it } from "vitest";
import { ARENA, zoneAt } from "../../lib/arenaManifest";
import {
  STUCK_WINDOW_SECONDS,
  pursuitDestination,
  rampEntryPoints,
  rampTopPoints,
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
/** Reachability mirroring the pre-terrain-merge arena: plateau+cliff and open water are unpathable. */
const arenaPath = (_from: Vec2, to: Vec2): boolean => {
  const zone = zoneAt([to.x, to.y]);
  return zone === "field" || zone === "shallow";
};

describe("ramp anchor points", () => {
  it("emits one dry-field entry per ramp arc", () => {
    const entries = rampEntryPoints();
    expect(entries).toHaveLength(ARENA.ramps.count);
    for (const e of entries) {
      expect(dist(e, vec(0, 0))).toBeGreaterThan(ARENA.moat.outer);
      expect(zoneAt([e.x, e.y])).toBe("field");
    }
  });

  it("emits one plateau-side top per ramp arc", () => {
    const tops = rampTopPoints();
    expect(tops).toHaveLength(ARENA.ramps.count);
    for (const t of tops) expect(zoneAt([t.x, t.y])).toBe("plateau");
  });
});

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
      preferPlateau: false,
    });
    expect(calls).toBe(2); // first roll rejected, second accepted
    expect(wp).toEqual(vec((0.1 * 2 - 1) * 2500, (0.9 * 2 - 1) * 2500));
  });

  it("falls back to the nearest ramp entry when every roll is unreachable", () => {
    const self = vec(2800, 100);
    const wp = rollHuntWaypoint({
      selfPos: self,
      rng: seq(0.5),
      canPath: nowhere,
      huntRange: 2500,
      preferPlateau: false,
    });
    const entries = rampEntryPoints();
    expect(entries).toContainEqual(wp);
    for (const e of entries) expect(dist(wp, self)).toBeLessThanOrEqual(dist(e, self));
  });

  it("never returns a waypoint on the plateau or in deep water under arena reachability", () => {
    const rng = seq(0.1, 0.3, 0.4, 0.7, 0.55, 0.62, 0.9, 0.05, 0.95);
    for (let i = 0; i < 50; i++) {
      const wp = rollHuntWaypoint({
        selfPos: vec(2800, 0),
        rng,
        canPath: arenaPath,
        huntRange: 2500,
        preferPlateau: false,
      });
      const zone = zoneAt([wp.x, wp.y]);
      expect(["field", "shallow"]).toContain(zone);
    }
  });

  it("heads for the nearest ramp top when contact-starved and the top is pathable", () => {
    const self = vec(0, 2800);
    const wp = rollHuntWaypoint({
      selfPos: self,
      rng: seq(0.5),
      canPath: anywhere,
      huntRange: 2500,
      preferPlateau: true,
    });
    const tops = rampTopPoints();
    expect(tops).toContainEqual(wp);
    for (const t of tops) expect(dist(wp, self)).toBeLessThanOrEqual(dist(t, self));
  });

  it("camps the nearest ramp entry when contact-starved but the plateau is unreachable", () => {
    const self = vec(0, -2900);
    const wp = rollHuntWaypoint({
      selfPos: self,
      rng: seq(0.5),
      canPath: arenaPath,
      huntRange: 2500,
      preferPlateau: true,
    });
    expect(rampEntryPoints()).toContainEqual(wp);
  });

  it("roams instead of re-picking the ramp mouth it already stands on", () => {
    const entries = rampEntryPoints();
    const self = entries[0]; // standing exactly at the mouth
    const wp = rollHuntWaypoint({
      selfPos: self,
      rng: seq(0.9, 0.9, 0.9), // roll at (2000,2000) — inside v2 moat, so every
      // roll is unpathable and control falls to the ramp-mouth fallback (the
      // path whose missing MIN_WAYPOINT_DIST guard let a mouth-parked bot pick
      // its own feet; teammate's huntNav fallback fix must roam it away instead)
      canPath: (_f, to) => dist(to, vec(0, 0)) > ARENA.moat.outer, // outer field only
      huntRange: 2500,
      preferPlateau: true,
    });
    expect(dist(wp, self)).toBeGreaterThan(300);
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

  it("routes via the reachable ramp entry nearest the sighting when blocked", () => {
    const lastSeen = vec(200, 100); // on the plateau — unpathable pre-merge
    const dest = pursuitDestination(vec(2800, 0), lastSeen, arenaPath);
    const entries = rampEntryPoints().filter(e => arenaPath(vec(0, 0), e));
    expect(entries).toContainEqual(dest);
    for (const e of entries) expect(dist(dest, lastSeen)).toBeLessThanOrEqual(dist(e, lastSeen));
  });

  it("returns the sighting as-is when nothing is pathable (watchdog drops it)", () => {
    const lastSeen = vec(0, 0);
    expect(pursuitDestination(vec(2800, 0), lastSeen, nowhere)).toEqual(lastSeen);
  });
});
