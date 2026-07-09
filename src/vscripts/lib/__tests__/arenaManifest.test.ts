import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ARENA, distFromCenter, angleOf, isOnRamp, zoneAt, heightAt } from "../arenaManifest";
import { currentVectorAt, segmentCrossesWater } from "../arenaManifest";
import { arrowCliffImpact, terrainLaunchAdjust } from "../arenaManifest";
import { rampEntryPoints, rampTopPoints, shopPoints } from "../arenaManifest";
import { MAX_PLAY_RADIUS, clampToArena, boxEdgeInset } from "../arenaManifest";
import { ruinBlockImpact } from "../arenaManifest";
import type { Vec2 } from "../arenaManifest";

describe("arena geometry", () => {
  // deep/shallow probes use an off-ramp angle (half-segment offset) since angle 0
  // sits exactly on ramp 0's center and would otherwise collide with the ramp
  // override (see the ramp test below, which exercises that overlap deliberately).
  const off = 2 * Math.PI / ARENA.ramps.count / 2;
  const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];

  it("classifies concentric zones by radius", () => {
    expect(zoneAt([0, 0])).toBe("plateau");          // center
    expect(zoneAt(atOff(1700))).toBe("cliff");       // overhang + drop band (off-ramp)
    expect(zoneAt([1700, 0])).toBe("field");         // graded ramp lane replaces the cliff on-ramp
    expect(zoneAt([2200, 0])).toBe("field");         // inner field ring 1984..2400
    expect(zoneAt(atOff(2700))).toBe("deep");        // moat bed (ground at bedZ)
    expect(zoneAt(atOff(2900))).toBe("shallow");     // outer bank below the waterline
    expect(zoneAt([3800, 0])).toBe("field");         // spawn ring, outer field
    expect(zoneAt([4400, 0])).toBe("rim");           // rim wall slope
  });

  it("makes ramp arcs dry passable field across the moat/cliff band", () => {
    // ramp 0 is centered at angle 0 → point on +x axis inside the moat band
    expect(isOnRamp([2600, 0])).toBe(true);
    expect(zoneAt([2600, 0])).toBe("field");         // dry bridge overrides 'deep'
    // graded span: the ramp starts just off the plateau lip
    expect(isOnRamp([1700, 0])).toBe(true);          // graded lane
    expect(isOnRamp([1600, 0])).toBe(false);         // r == plateau.radius stays plateau
    // a point far from any ramp center stays water
    const p: [number, number] = [2700 * Math.cos(off), 2700 * Math.sin(off)];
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

  it("heightAt mirrors the mesh profile band-for-band", () => {
    expect(heightAt([0, 0])).toBe(ARENA.plateau.z);                 // 384 raised top
    expect(heightAt(atOff(1660))).toBe(ARENA.plateau.z);            // flat overhang
    expect(heightAt(atOff(1760))).toBeCloseTo(256, 0);              // mid cliff drop (terrainZones probe)
    expect(heightAt(atOff(2100))).toBe(ARENA.field.z);              // inner field (off-ramp)
    // on-ramp: monotonic straight grade plateau lip -> field
    expect(heightAt([1600, 0])).toBe(ARENA.plateau.z);
    expect(heightAt([1792, 0])).toBe(256);                          // lane midpoint (axis-exact radius)
    expect(heightAt([1984, 0])).toBe(ARENA.field.z);
    expect(heightAt([2700, 0])).toBe(ARENA.field.z);                // dry bridge
    expect(heightAt(atOff(2700))).toBe(ARENA.moat.bedZ);            // moat bed
    // field mounts: flat 384 top at each mount center, graded side, clear field between
    expect(heightAt([3423.8, 1112.5])).toBe(ARENA.mounts.z);        // mount 0 top (angle 18)
    expect(heightAt([3800, 0])).toBe(ARENA.field.z);                // spawn point clear of mounts
    // Box-edge keyed wall (Task 5.5): probe on-axis, not off-ramp-diagonal —
    // atOff(4400)/atOff(4600) used to land in the OLD circular rim band, but
    // at that angle they're still well inside the rectangular play box now
    // (see "rectangular play boundary" below for the diagonal-corner pins).
    expect(heightAt([4400, 0])).toBeCloseTo(364, 0);                // mid rim wall
    expect(heightAt([4600, 0])).toBe(ARENA.rim.z);                  // beyond the wall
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
    expect(currentVectorAt([2200, 0])).toEqual([0, 0]);              // inner field ring: no flow
    expect(currentVectorAt([2600, 0])).toEqual([0, 0]); // on ramp 0 (angle 0), inside moat band → dry
    const shallow = atOff(2900);
    const cur = currentVectorAt(shallow);
    expect(Math.hypot(...cur)).toBeCloseTo(ARENA.river.currentSpeed);           // full current speed
    expect(cur[0] * shallow[0] + cur[1] * shallow[1]).toBeCloseTo(0);           // tangential (perp to radial)
    expect(shallow[0] * cur[1] - shallow[1] * cur[0]).toBeLessThan(0);          // clockwise
    expect(Math.hypot(...currentVectorAt(atOff(2700)))).toBeCloseTo(ARENA.river.currentSpeed); // deep
  });

  it("detects a shot that crosses the moat", () => {
    expect(segmentCrossesWater([0, 0], [1700, 0])).toBe(false);     // plateau→ramp lane, no water
    expect(segmentCrossesWater(atOff(3800), [0, 0])).toBe(true);    // off-ramp spawn→center crosses moat
  });
});

describe("arrow vs terrain", () => {
  // Angle 0 is ramp 0's center (dry); use an off-ramp angle for in-water probes.
  const off = (2 * Math.PI) / ARENA.ramps.count / 2;
  const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];

  it("blocks a field→plateau shot at the cliff, not a plateau→plateau shot", () => {
    // from the inner field ring toward center (off-ramp): the graded cliff
    // face rises well above the arrow's clearance. Angle 0 no longer works
    // here — it's a walkable graded lane.
    const start = atOff(2200);
    const len = Math.hypot(...start);
    const hit = arrowCliffImpact(start, [-start[0] / len, -start[1] / len], 800);
    expect(hit).not.toBeNull();
    expect(hit!).toBeLessThan(800);
    // the same shot along ramp 0's centerline flies up the lane unblocked
    expect(arrowCliffImpact([2200, 0], [-1, 0], 800)).toBeNull();
    // from on the plateau shooting across it: same elevation, no block
    expect(arrowCliffImpact([0, 0], [1, 0], 1000)).toBeNull();
  });

  it("terrainLaunchAdjust clamps distance at a cliff and slows over water", () => {
    const over = terrainLaunchAdjust({ origin: [3800, 0], dir: [-1, 0], range: 6500, speed: 1000 });
    expect(over.distance).toBeLessThan(6500);                       // stopped at the far cliff face
    // a purely-in-water shot (off-ramp) is slowed but hits no uphill wall
    const start = atOff(2900);
    const wet = terrainLaunchAdjust({ origin: start, dir: [0, -1], range: 200, speed: 1000 });
    expect(wet.speed).toBeCloseTo(1000 * ARENA.projectile.waterSpeedPct / 100);
    // a dry same-elevation shot is untouched
    const dry = terrainLaunchAdjust({ origin: [0, 0], dir: [1, 0], range: 500, speed: 1000 });
    expect(dry).toEqual({ speed: 1000, distance: 500 });
  });
});

describe("rectangular play boundary", () => {
  it("clamps X and Y independently to the box", () => {
    const r = clampToArena([9999, 0]);
    expect(r.clamped).toBe(true);
    expect(r.x).toBeCloseTo(ARENA.play.halfWidth + ARENA.center[0]);
    expect(r.y).toBeCloseTo(0);
  });
  it("leaves a point inside the box untouched", () => {
    const inside = clampToArena([ARENA.play.halfWidth - 10, ARENA.play.halfHeight - 10]);
    expect(inside.clamped).toBe(false);
  });
  it("clamps a corner-exceeding point on both axes", () => {
    const r = clampToArena([ARENA.play.halfWidth + 500, -(ARENA.play.halfHeight + 500)]);
    expect(r.x).toBeCloseTo(ARENA.play.halfWidth);
    expect(r.y).toBeCloseTo(-ARENA.play.halfHeight);
  });
  it("keeps the whole spawn ring inside the play box", () => {
    // inscribed circle must fit with a margin so heroes don't spawn on the wall
    expect(ARENA.spawnRadius).toBeLessThanOrEqual(MAX_PLAY_RADIUS - 200);
  });
});

describe("rectangular rim mesh (box wall, not circle — Task 5.5)", () => {
  // Key regression guard: a diagonal point inside the box on both axes but
  // OUTSIDE the old circle (r ≈ 5657 > rim.outer=4500) must stay flat field —
  // proving the corner is a flat clearing now, not a rim.z=600 perch (the
  // exact void-camp the leash exists to kill, reopened in all 4 corners by
  // the old radial rim band).
  it("classifies a box corner interior point as flat field, not a rim perch", () => {
    expect(zoneAt([4000, 4000])).toBe("field");
    expect(heightAt([4000, 4000])).toBe(ARENA.field.z);
    expect(boxEdgeInset([4000, 4000])).toBeGreaterThan(0);
  });

  it("classifies just past an axis edge as a rising rim wall", () => {
    expect(zoneAt([4310, 0])).toBe("rim");
    expect(heightAt([4310, 0])).toBeGreaterThan(ARENA.field.z);
  });

  it("classifies a true corner just outside the box as rim", () => {
    expect(zoneAt([4400, 4400])).toBe("rim");
  });

  it("classifies far beyond the box as the flat rim top", () => {
    expect(heightAt([5000, 5000])).toBe(ARENA.rim.z);
  });
});

describe("ruin blockers (Phase 2 Task 6 — LoS cover)", () => {
  it("places a non-empty set of ruins inside the box, clear of spawns/shop/ramps/moat", () => {
    expect(ARENA.ruins.length).toBeGreaterThan(0);
    const shops = shopPoints();
    for (const ruin of ARENA.ruins) {
      const p: Vec2 = [ruin.x, ruin.y];
      // fully inside the play box, with room to spare
      expect(Math.abs(ruin.x) + ruin.radius).toBeLessThan(ARENA.play.halfWidth);
      expect(Math.abs(ruin.y) + ruin.radius).toBeLessThan(ARENA.play.halfHeight);
      // outside the moat ring entirely (never floats over water)
      expect(distFromCenter(p) - ruin.radius).toBeGreaterThan(ARENA.moat.outer);
      // clear of the ramp lane corridors
      expect(isOnRamp(p)).toBe(false);
      // clear of both shop points
      for (const s of shops) {
        expect(Math.hypot(p[0] - s[0], p[1] - s[1])).toBeGreaterThan(600 + ruin.radius);
      }
      // clear of every spawn point on the ring (10-slot FFA ring, matches spawnPositions.ts)
      const slots = 10;
      for (let slot = 0; slot < slots; slot++) {
        const a = (2 * Math.PI * slot) / slots;
        const sx = ARENA.spawnRadius * Math.cos(a);
        const sy = ARENA.spawnRadius * Math.sin(a);
        expect(Math.hypot(p[0] - sx, p[1] - sy)).toBeGreaterThan(300 + ruin.radius);
      }
    }
  });
});

describe("arrows blocked by ruin cover (Phase 2 Task 8)", () => {
  it("stops an arrow at the near edge of a ruin in its path", () => {
    const ruin = ARENA.ruins[0];
    const origin: Vec2 = [ruin.x - 1000, ruin.y];
    const dir: Vec2 = [1, 0];
    const d = ruinBlockImpact(origin, dir, 3000);
    expect(d).not.toBeNull();
    expect(d!).toBeCloseTo(1000 - ruin.radius, -1);
  });

  it("returns null when no ruin is on the path", () => {
    expect(ruinBlockImpact([0, 0], [0, 1], 100)).toBeNull();
  });

  it("folds ruin blocking into terrainLaunchAdjust range clamping", () => {
    const ruin = ARENA.ruins[0];
    const origin: Vec2 = [ruin.x - 1000, ruin.y];
    const { distance } = terrainLaunchAdjust({ origin, dir: [1, 0], range: 3000, speed: 1000 });
    expect(distance).toBeCloseTo(1000 - ruin.radius, -1);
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

  it("pins the exact mesh profile constants (guards against silent drift)", () => {
    // Literal pins: changing any of these forces a conscious test update AND
    // a re-export of mapgen/arena.json (the mesh generator's ground truth).
    // They mirror mapgen/mesh_heights.py — the two must agree or gameplay
    // zones and the compiled terrain diverge.
    expect(ARENA.plateau.radius).toBe(1600);
    expect(ARENA.plateau.z).toBe(384);
    expect(ARENA.plateau.topFlatEnd).toBe(1664);   // off-ramp flat overhang
    expect(ARENA.plateau.cliffDropEnd).toBe(1856); // 384->128 over 192u ≈ 53° BLOCKS
    expect(ARENA.plateau.rampEnd).toBe(1984);      // 384->128 over 384u ≈ 34° WALKS
    expect(ARENA.moat.inner).toBe(2400);
    expect(ARENA.moat.bankInEnd).toBe(2550);       // 128->40 over 150u ≈ 30° WALKS (wadeable)
    expect(ARENA.moat.bankOutStart).toBe(2850);
    expect(ARENA.moat.outer).toBe(3000);
    expect(ARENA.moat.bedZ).toBe(40);
    expect(ARENA.moat.waterZ).toBe(96);            // water plane above bed, below field/bridges
    expect(ARENA.rim.inner).toBe(4300);
    expect(ARENA.rim.outer).toBe(4500);            // 128->600 over 200u ≈ 67° BLOCKS
    expect(ARENA.rim.z).toBe(600);
    expect(ARENA.mounts.ringRadius).toBe(3600);    // field mounts (map v2)
    expect(ARENA.mounts.topRadius).toBe(250);
    expect(ARENA.mounts.baseRadius).toBe(570);     // 384->128 over 320u ≈ 39° WALKS
    expect(ARENA.mounts.z).toBe(384);
    expect(ARENA.mounts.angleOffsetDeg).toBe(18);  // clears ramp lanes + spawn angles
    // Camera clamp (2026-07-07 playtest: "map looks infinite") — rim.outer
    // 4500 + 300 margin so the rim wall is fully visible but the void isn't.
    expect(ARENA.cameraBound).toBe(4800);
    expect(ARENA.cameraBound).toBeGreaterThan(ARENA.rim.outer);

    // Inclusivity pins: probe EXACTLY on each seam using axis coordinates so
    // the radius is an exact integer. +x (angle 0) is ramp 0's centerline —
    // off-ramp seams use -x (angle 180°) so the ramp can't mask them. A <=/<
    // flip in zoneAt/heightAt flips one of these and fails the test.
    expect(zoneAt([1600, 0])).toBe("plateau");   // r == plateau.radius (<=; ramp span is exclusive)
    expect(zoneAt([-1856, 0])).toBe("cliff");    // r == cliffDropEnd (<=)
    expect(zoneAt([-1860, 0])).toBe("field");    // just past the drop
    expect(zoneAt([1984, 0])).toBe("field");     // ramp seam: graded lane, not wall
    expect(zoneAt([-2400, 0])).toBe("field");    // bank top is at field level — still dry
    expect(zoneAt([-2500, 0])).toBe("shallow");  // bank below the waterline
    expect(zoneAt([-2700, 0])).toBe("deep");     // bed
    expect(zoneAt([-2900, 0])).toBe("shallow");  // outer bank below the waterline
    expect(zoneAt([-3000, 0])).toBe("field");    // r == moat.outer → bank top, dry
    // Box-edge keyed (Task 5.5): r == rim.inner == play.halfWidth sits exactly
    // ON the box edge (inset == 0), which is inclusive-inside — "field", not
    // the old radial "rim". The wall starts just past the edge (see the
    // "rectangular play boundary" describe block below for the box pins).
    expect(zoneAt([4300, 0])).toBe("field");     // r == rim.inner == box edge
    expect(zoneAt([4700, 0])).toBe("rim");       // beyond the wall stays raised (600)
  });

  it("arena.json mirrors ARENA.play", () => {
    const j = JSON.parse(readFileSync(join(__dirname, "../../../../mapgen/arena.json"), "utf8"));
    expect(j.play).toEqual({ halfWidth: ARENA.play.halfWidth, halfHeight: ARENA.play.halfHeight });
  });

  it("arena.json mirrors ARENA.ruins (single coordinate source for props + blockers)", () => {
    const j = JSON.parse(readFileSync(join(__dirname, "../../../../mapgen/arena.json"), "utf8"));
    expect(j.ruins).toEqual(ARENA.ruins.map((r) => ({ x: r.x, y: r.y, radius: r.radius })));
  });
});
