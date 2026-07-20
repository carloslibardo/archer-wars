import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ARENA, distFromCenter, angleOf, zoneAt, heightAt, roundForExport } from "../arenaManifest";
import { arrowCliffImpact, terrainLaunchAdjust } from "../arenaManifest";
import { shopPoints } from "../arenaManifest";
import { MAX_PLAY_RADIUS, clampToArena, boxEdgeInset } from "../arenaManifest";
import { ruinBlockImpact } from "../arenaManifest";
import type { Vec2 } from "../arenaManifest";

describe("flattened interior (Phase 3)", () => {
  it("ARENA no longer carries the removed moat/plateau/mounts/ramps/river/slow/projectile fields", () => {
    expect(ARENA).not.toHaveProperty("moat");
    expect(ARENA).not.toHaveProperty("plateau");
    expect(ARENA).not.toHaveProperty("mounts");
    expect(ARENA).not.toHaveProperty("ramps");
    expect(ARENA).not.toHaveProperty("river");
    expect(ARENA).not.toHaveProperty("slow");
    expect(ARENA).not.toHaveProperty("projectile");
  });

  it("classifies the center as flat field, not plateau", () => {
    expect(zoneAt([0, 0])).toBe("field");
    expect(heightAt([0, 0])).toBe(ARENA.field.z);
  });

  it("classifies every interior point, near or far from center, as field", () => {
    expect(zoneAt([4000, 4000])).toBe("field");
    expect(heightAt([4000, 4000])).toBe(ARENA.field.z);
    expect(zoneAt([1600, 0])).toBe("field");
    expect(zoneAt([2600, 0])).toBe("field");
    expect(zoneAt([3800, 0])).toBe("field"); // spawn ring
  });

  it("classifies just past the box edge as the rising rim wall, and beyond it as the flat rim top", () => {
    expect(zoneAt([4310, 0])).toBe("rim");
    expect(heightAt([4310, 0])).toBeGreaterThan(ARENA.field.z);
    expect(zoneAt([4400, 4400])).toBe("rim");
    expect(heightAt([5000, 5000])).toBe(ARENA.rim.z);
  });
});

describe("arena geometry", () => {
  it("angleOf returns 0..2π", () => {
    expect(angleOf([1, 0])).toBeCloseTo(0);
    expect(angleOf([0, 1])).toBeCloseTo(Math.PI / 2);
    expect(angleOf([-1, 0])).toBeCloseTo(Math.PI);
    expect(angleOf([0, -1])).toBeCloseTo(3 * Math.PI / 2);
  });

  it("heightAt mirrors the mesh profile band-for-band (flat field -> rim wall -> rim top)", () => {
    expect(heightAt([0, 0])).toBe(ARENA.field.z);
    expect(heightAt([2700, 0])).toBe(ARENA.field.z);
    expect(heightAt([3800, 0])).toBe(ARENA.field.z); // spawn point
    expect(heightAt([4300, 0])).toBe(ARENA.field.z); // r == box edge, still inside
    expect(heightAt([4400, 0])).toBeCloseTo(364, 0); // mid rim wall
    expect(heightAt([4600, 0])).toBe(ARENA.rim.z); // beyond the wall
  });
});

describe("arrow vs terrain", () => {
  it("does not block a shot that never leaves the flat interior", () => {
    expect(arrowCliffImpact([0, 0], [1, 0], 1000)).toBeNull();
    expect(arrowCliffImpact([2200, 0], [-1, 0], 800)).toBeNull();
  });

  it("blocks a shot at the rim wall", () => {
    const hit = arrowCliffImpact([3800, 0], [1, 0], 1200);
    expect(hit).not.toBeNull();
    expect(hit!).toBeLessThan(1200);
  });

  it("terrainLaunchAdjust clamps distance at the rim wall and passes speed through unchanged", () => {
    const over = terrainLaunchAdjust({ origin: [3800, 0], dir: [1, 0], range: 1500, speed: 1000 });
    expect(over.distance).toBeLessThan(1500); // stopped at the rim wall
    expect(over.speed).toBe(1000); // no water-speed branch anymore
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
  it("places a non-empty set of ruins inside the box, clear of spawns/shop", () => {
    expect(ARENA.ruins.length).toBeGreaterThan(0);
    const shops = shopPoints();
    for (const ruin of ARENA.ruins) {
      const p: Vec2 = [ruin.x, ruin.y];
      // fully inside the play box, with room to spare
      expect(Math.abs(ruin.x) + ruin.radius).toBeLessThan(ARENA.play.halfWidth);
      expect(Math.abs(ruin.y) + ruin.radius).toBeLessThan(ARENA.play.halfHeight);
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

describe("denser ruin field (Phase 3 Task P3-3 — more cover on the flat map)", () => {
  it("ships 9-12 ruins (up from the pre-flatten 5), spread across the field", () => {
    expect(ARENA.ruins.length).toBeGreaterThanOrEqual(9);
    expect(ARENA.ruins.length).toBeLessThanOrEqual(12);
  });

  it("leaves a clear zone around dead-center for the opening clash", () => {
    for (const ruin of ARENA.ruins) {
      const d = Math.hypot(ruin.x, ruin.y);
      expect(d - ruin.radius).toBeGreaterThan(1200);
    }
  });

  it("keeps every ruin pair spread out — no overlapping or clustered blocker circles", () => {
    const ruins = ARENA.ruins;
    for (let i = 0; i < ruins.length; i++) {
      for (let j = i + 1; j < ruins.length; j++) {
        const d = Math.hypot(ruins[i].x - ruins[j].x, ruins[i].y - ruins[j].y);
        expect(d).toBeGreaterThan(ruins[i].radius + ruins[j].radius + 300);
      }
    }
  });

  it("varies ruin radius deterministically within the 200-280 band (visual variety, not uniform)", () => {
    const radii = new Set(ARENA.ruins.map((r) => r.radius));
    for (const r of ARENA.ruins) {
      expect(r.radius).toBeGreaterThanOrEqual(200);
      expect(r.radius).toBeLessThanOrEqual(280);
    }
    expect(radii.size).toBeGreaterThan(1);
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
    expect(ARENA.rim.outer).toBeGreaterThan(ARENA.rim.inner);
    expect(ARENA.spawnRadius).toBeGreaterThan(0);
    expect(ARENA.spawnRadius).toBeLessThan(ARENA.rim.inner);
  });

  it("pins the exact mesh profile constants (guards against silent drift)", () => {
    // Literal pins: changing any of these forces a conscious test update AND
    // a re-export of mapgen/arena.json (the mesh generator's ground truth).
    // They mirror mapgen/mesh_heights.py — the two must agree or gameplay
    // zones and the compiled terrain diverge.
    expect(ARENA.field.z).toBe(128);
    expect(ARENA.rim.inner).toBe(4300);
    expect(ARENA.rim.outer).toBe(4500);            // 128->600 over 200u ≈ 67° BLOCKS
    expect(ARENA.rim.z).toBe(600);
    // Camera clamp (2026-07-07 playtest: "map looks infinite") — rim.outer
    // 4500 + 300 margin so the rim wall is fully visible but the void isn't.
    expect(ARENA.cameraBound).toBe(4800);
    expect(ARENA.cameraBound).toBeGreaterThan(ARENA.rim.outer);

    // Inclusivity pins: probe EXACTLY on each seam using axis coordinates.
    expect(zoneAt([0, 0])).toBe("field");
    expect(zoneAt([4300, 0])).toBe("field");     // r == rim.inner == box edge
    expect(zoneAt([4700, 0])).toBe("rim");       // beyond the wall stays raised (600)
  });

  it("arena.json mirrors ARENA.play", () => {
    const j = JSON.parse(readFileSync(join(__dirname, "../../../../mapgen/arena.json"), "utf8"));
    expect(j.play).toEqual({ halfWidth: ARENA.play.halfWidth, halfHeight: ARENA.play.halfHeight });
  });

  it("arena.json mirrors ARENA.ruins (single coordinate source for props + blockers)", () => {
    const j = JSON.parse(readFileSync(join(__dirname, "../../../../mapgen/arena.json"), "utf8"));
    expect(j.ruins).toEqual(
      ARENA.ruins.map((r) => ({ x: roundForExport(r.x), y: roundForExport(r.y), radius: roundForExport(r.radius) })),
    );
  });
});
