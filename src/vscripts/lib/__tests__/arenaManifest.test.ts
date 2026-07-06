import { describe, it, expect } from "vitest";
import { ARENA, distFromCenter, angleOf, isOnRamp, zoneAt, heightAt } from "../arenaManifest";
import { currentVectorAt, segmentCrossesWater } from "../arenaManifest";
import { arrowCliffImpact, terrainLaunchAdjust } from "../arenaManifest";
import { rampEntryPoints, rampTopPoints } from "../arenaManifest";

describe("arena geometry", () => {
  it("classifies concentric zones by radius", () => {
    // deep/shallow probes use an off-ramp angle (half-segment offset) since angle 0
    // sits exactly on ramp 0's center and would otherwise collide with the ramp
    // override (see the ramp test below, which exercises that overlap deliberately).
    const off = 2 * Math.PI / ARENA.ramps.count / 2;
    const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];
    expect(zoneAt([0, 0])).toBe("plateau");          // center
    expect(zoneAt(atOff(1500))).toBe("cliff");       // 1400..1600 (off-ramp; angle 0 is now graded ramp)
    expect(zoneAt([1500, 0])).toBe("field");         // graded ramp lane replaces the cliff on-ramp
    expect(zoneAt([1750, 0])).toBe("field");         // inner field ring 1600..1900
    expect(zoneAt(atOff(2100))).toBe("deep");        // 1900..2250
    expect(zoneAt(atOff(2400))).toBe("shallow");     // 2250..2500
    expect(zoneAt([3000, 0])).toBe("field");         // spawn ring, outer field
    expect(zoneAt([3400, 0])).toBe("rim");           // 3200..3600
  });

  it("makes ramp arcs dry passable field across the moat/cliff band", () => {
    // ramp 0 is centered at angle 0 → point on +x axis inside the moat band
    expect(isOnRamp([2100, 0])).toBe(true);
    expect(zoneAt([2100, 0])).toBe("field");         // overrides 'deep'
    // graded span: the ramp now starts just off the plateau top, not at the moat
    expect(isOnRamp([1500, 0])).toBe(true);          // graded cliff landing
    expect(isOnRamp([1400, 0])).toBe(false);         // r == plateau.radius stays plateau
    // a point far from any ramp center stays water
    const between = 2 * Math.PI / ARENA.ramps.count / 2; // half-segment offset angle
    const p: [number, number] = [2100 * Math.cos(between), 2100 * Math.sin(between)];
    expect(isOnRamp(p)).toBe(false);
    expect(zoneAt(p)).toBe("deep");
  });

  it("exposes ramp end points for bot waypointing", () => {
    const entries = rampEntryPoints();
    const tops = rampTopPoints();
    expect(entries).toHaveLength(ARENA.ramps.count);
    expect(tops).toHaveLength(ARENA.ramps.count);
    // ramp 0 is due east; every point sits on its ring radius
    expect(entries[0].x).toBeCloseTo(ARENA.moat.outer);
    expect(entries[0].y).toBeCloseTo(0);
    expect(tops[0].x).toBeCloseTo(ARENA.plateau.radius);
    expect(tops[0].y).toBeCloseTo(0);
    for (const p of entries) expect(Math.hypot(p.x, p.y)).toBeCloseTo(ARENA.moat.outer);
    for (const p of tops) expect(Math.hypot(p.x, p.y)).toBeCloseTo(ARENA.plateau.radius);
    // each end point is on its ramp arc (entry) / at its top seam (top)
    for (const p of entries) expect(isOnRamp([p.x, p.y])).toBe(true);
  });

  it("heightAt raises plateau and rim above the field", () => {
    expect(heightAt([0, 0])).toBe(ARENA.plateau.z);
    expect(heightAt([1750, 0])).toBe(ARENA.field.z);
    expect(heightAt([3400, 0])).toBeGreaterThan(ARENA.field.z);
  });

  it("angleOf returns 0..2π", () => {
    expect(angleOf([1, 0])).toBeCloseTo(0);
    expect(angleOf([0, 1])).toBeCloseTo(Math.PI / 2);
    expect(angleOf([-1, 0])).toBeCloseTo(Math.PI);
    expect(angleOf([0, -1])).toBeCloseTo(3 * Math.PI / 2);
  });
});

describe("river flow", () => {
  // Angle 0 sits on ramp 0's center (dry passable bridge). Probe water at an
  // off-ramp (half-segment) angle so points classify as shallow/deep, not field.
  const off = (2 * Math.PI) / ARENA.ramps.count / 2;
  const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];

  it("pushes tangentially (clockwise) at current speed, only in water", () => {
    expect(currentVectorAt([1750, 0])).toEqual([0, 0]);              // inner field ring: no flow
    expect(currentVectorAt([2100, 0])).toEqual([0, 0]); // on ramp 0 (angle 0), inside moat band → dry
    const shallow = atOff(2400);
    const cur = currentVectorAt(shallow);
    expect(Math.hypot(...cur)).toBeCloseTo(ARENA.river.currentSpeed);           // full current speed
    expect(cur[0] * shallow[0] + cur[1] * shallow[1]).toBeCloseTo(0);           // tangential (perp to radial)
    expect(shallow[0] * cur[1] - shallow[1] * cur[0]).toBeLessThan(0);          // clockwise
    expect(Math.hypot(...currentVectorAt(atOff(2100)))).toBeCloseTo(ARENA.river.currentSpeed); // deep
  });

  it("detects a shot that crosses the moat", () => {
    expect(segmentCrossesWater([0, 0], [1500, 0])).toBe(false);     // plateau→cliff, no water
    expect(segmentCrossesWater(atOff(3000), [0, 0])).toBe(true);    // off-ramp spawn→center crosses moat
  });
});

describe("arrow vs terrain", () => {
  // Angle 0 is ramp 0's center (dry); use an off-ramp angle for in-water probes.
  const off = (2 * Math.PI) / ARENA.ramps.count / 2;
  const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];

  it("blocks a field→plateau shot at the cliff, not a plateau→plateau shot", () => {
    // from the inner field ring toward center (off-ramp): hits the plateau
    // cliff (uphill). Angle 0 no longer works here — it's a graded ramp now.
    const start = atOff(1750);
    const len = Math.hypot(...start);
    const hit = arrowCliffImpact(start, [-start[0] / len, -start[1] / len], 800);
    expect(hit).not.toBeNull();
    expect(hit!).toBeLessThan(800);
    // the same shot along ramp 0's centerline flies up the graded lane unblocked
    expect(arrowCliffImpact([1750, 0], [-1, 0], 800)).toBeNull();
    // from on the plateau shooting across it: same elevation, no block
    expect(arrowCliffImpact([0, 0], [1, 0], 1000)).toBeNull();
  });

  it("terrainLaunchAdjust clamps distance at a cliff and slows over water", () => {
    const over = terrainLaunchAdjust({ origin: [3000, 0], dir: [-1, 0], range: 5000, speed: 1000 });
    expect(over.distance).toBeLessThan(5000);                       // stopped at the plateau cliff
    // a purely-in-water shot (off-ramp) is slowed but hits no uphill wall
    const start = atOff(2400);
    const wet = terrainLaunchAdjust({ origin: start, dir: [0, -1], range: 200, speed: 1000 });
    expect(wet.speed).toBeCloseTo(1000 * ARENA.projectile.waterSpeedPct / 100);
    // a dry same-elevation shot is untouched
    const dry = terrainLaunchAdjust({ origin: [0, 0], dir: [1, 0], range: 500, speed: 1000 });
    expect(dry).toEqual({ speed: 1000, distance: 500 });
  });
});

describe("arena.json export contract", () => {
  it("ARENA exposes the fields the terrain generator consumes", () => {
    expect(ARENA.plateau.radius).toBeGreaterThan(0);
    expect(ARENA.moat.outer).toBeGreaterThan(ARENA.moat.inner);
    expect(ARENA.rim.outer).toBeGreaterThan(ARENA.rim.inner);
    expect(ARENA.ramps.count).toBeGreaterThanOrEqual(1);
    expect(ARENA.spawnRadius).toBeGreaterThan(ARENA.moat.outer);
    expect(ARENA.spawnRadius).toBeLessThan(ARENA.rim.inner);
  });

  it("pins the exact zone boundary radii (guards against silent constant drift)", () => {
    // Literal pins: changing any of these ARENA constants forces a conscious test
    // update AND a re-export of mapgen/arena.json (the generator's ground truth).
    expect(ARENA.plateau.radius).toBe(1400);
    expect(ARENA.plateau.cliffBand).toBe(200);
    expect(ARENA.moat.inner).toBe(1900);
    expect(ARENA.moat.outer).toBe(2500);
    expect(ARENA.moat.shallowBand).toBe(250);
    expect(ARENA.rim.inner).toBe(3200);
    expect(ARENA.rim.outer).toBe(3600);

    expect(ARENA.ramps.gradeStep).toBe(384);     // 1.5 tile cells — GridNav-walkable ramp grade

    // Inclusivity pins: probe EXACTLY on each seam using axis coordinates so the
    // radius is an exact integer (cos/sin would drift it a hair off the seam and
    // flip the result). +x (angle 0) is ramp 0's centerline — since the ramp span
    // now covers the cliff band too, cliff/moat seams use -x (angle 180° is
    // off-ramp) so the ramp can't mask them. A <=/< flip in zoneAt flips one of
    // these and fails the test.
    expect(zoneAt([1400, 0])).toBe("plateau");   // r == plateau.radius (<=; ramp span is exclusive)
    expect(zoneAt([-1600, 0])).toBe("cliff");    // r == plateau.radius + cliffBand (<=)
    expect(zoneAt([1600, 0])).toBe("field");     // same seam on-ramp: graded lane, not cliff
    expect(zoneAt([-1900, 0])).toBe("deep");     // r == moat.inner → first water band
    expect(zoneAt([-2250, 0])).toBe("shallow");  // r == deep/shallow seam
    expect(zoneAt([-2500, 0])).toBe("field");    // r == moat.outer → exits water
    expect(zoneAt([3200, 0])).toBe("rim");       // r == rim.inner
    expect(zoneAt([3600, 0])).toBe("field");     // r == rim.outer → outside arena
  });
});
