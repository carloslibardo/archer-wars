# Terrain Gameplay Layer Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the river + high-ground gameplay layer (movement slow, tangential current, projectile water-drag, arrow-blocking cliffs, high-ground vision) driven by a shared analytic arena manifest — working on today's flat map, with zero terrain geometry required.

**Architecture:** One pure-data/pure-geometry module (`arenaManifest.ts`) is the single source of truth for the concentric arena (plateau → moat → rim). All gameplay reads it: a per-hero tracker modifier polls `zoneAt(pos)` and toggles effect modifiers; the 4 damaging arrow abilities route their launch through a pure `terrainLaunchAdjust`. Because zones are analytic radius math (not engine height queries), everything works before any real terrain is generated. The manifest is also exported to `mapgen/arena.json` for the later terrain-generation plan to consume.

**Tech Stack:** TypeScript → Lua via TypeScriptToLua (tstl), vitest (Mac unit tests), bun (runner). Modifiers/abilities via the repo's `dota_ts_adapter`.

## Global Constraints

- **Language:** English everywhere (code, comments, commits). Strict TypeScript.
- **Runner:** bun. Build = `bun run build`. Unit tests = vitest.
- **Pure-logic-in-`lib/` rule:** game-API-free logic lives in `src/vscripts/lib/` and is unit-tested in `src/vscripts/lib/__tests__/`. Modifiers/systems (touch the game API) are NOT vitest-tested — their gate is `bun run build` (typecheck + tstl compile); behavior is verified later on the VM smoke test.
- **Never edit compiled Lua** (`game/scripts/vscripts/**/*.lua`) — build output, gitignored.
- **Base-hero override invariant:** heroes spawn as base names; the tracker attaches to the spawned hero entity via `npc_spawned` + `IsRealHero()` (covers bots too), never via `GetSelectedHeroEntity`.
- **Skillshot / arrowHitPipeline invariant:** ults deliberately bypass `arrowHitPipeline`; this plan only touches the 4 damaging arrow abilities (`archer_arrow`, `archer_spread_shot`, `archer_sniper_shot`, `archer_explosive_arrow`), so ults also ignore water-drag and cliffs — intentional.
- **Manifest numbers are DESIGN-FRESH balance knobs** — tunable, not architecture.

---

## File Structure

**Create:**
- `src/vscripts/lib/arenaManifest.ts` — `ARENA` constants + pure geometry/combat helpers.
- `src/vscripts/lib/__tests__/arenaManifest.test.ts` — vitest unit tests.
- `scripts/export-arena.ts` — bun script: writes `mapgen/arena.json` from `ARENA`.
- `mapgen/arena.json` — committed export (consumed by the future terrain plan).
- `src/vscripts/modifiers/modifier_in_water.ts` — slow + current push.
- `src/vscripts/modifiers/modifier_high_ground.ts` — bonus vision on plateau.
- `src/vscripts/modifiers/modifier_terrain_tracker.ts` — per-hero brain (polls zone, toggles the two above).
- `src/vscripts/systems/terrainZones.ts` — attaches the tracker on hero spawn.

**Modify:**
- `src/vscripts/GameMode.ts` — import the 3 modifiers; construct `TerrainZones`.
- `src/vscripts/abilities/archer_arrow.ts` — route launch through `terrainLaunchAdjust`.
- `src/vscripts/abilities/archer_spread_shot.ts` — same.
- `src/vscripts/abilities/archer_sniper_shot.ts` — same.
- `src/vscripts/abilities/archer_explosive_arrow.ts` — same.

**Types:** `Vec2 = readonly [number, number]` is the currency of all pure fns — plain tuples so tests need no game types. Runtime callers convert `Vector` → `[x, y]`.

---

## Task 1: Arena manifest — constants + zone/height geometry

**Files:**
- Create: `src/vscripts/lib/arenaManifest.ts`
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `ARENA` (const object, shape below).
  - `type Vec2 = readonly [number, number]`
  - `type Zone = "plateau" | "cliff" | "field" | "shallow" | "deep" | "rim"`
  - `distFromCenter(p: Vec2): number`
  - `angleOf(p: Vec2): number` (radians, 0..2π)
  - `isOnRamp(p: Vec2): boolean`
  - `zoneAt(p: Vec2): Zone`
  - `heightAt(p: Vec2): number`

- [ ] **Step 1: Write the failing test**

```ts
// src/vscripts/lib/__tests__/arenaManifest.test.ts
import { describe, it, expect } from "vitest";
import { ARENA, distFromCenter, angleOf, isOnRamp, zoneAt, heightAt } from "../arenaManifest";

describe("arena geometry", () => {
  it("classifies concentric zones by radius", () => {
    // angle 0 is ramp 0's center (dry); probe water bands at an off-ramp angle
    const off = (2 * Math.PI) / ARENA.ramps.count / 2;
    const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];
    expect(zoneAt([0, 0])).toBe("plateau");          // center
    expect(zoneAt([1500, 0])).toBe("cliff");         // 1400..1600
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
    // a point far from any ramp center stays water
    const between = 2 * Math.PI / ARENA.ramps.count / 2; // half-segment offset angle
    const p: [number, number] = [2100 * Math.cos(between), 2100 * Math.sin(between)];
    expect(isOnRamp(p)).toBe(false);
    expect(zoneAt(p)).toBe("deep");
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts`
Expected: FAIL — cannot resolve `../arenaManifest`.

- [ ] **Step 3: Write minimal implementation**

```ts
// src/vscripts/lib/arenaManifest.ts

/**
 * Single source of truth for the concentric Archer Wars arena.
 * Pure data + pure geometry — NO game API, unit-tested on Mac.
 * Consumed by (a) the runtime terrain gameplay and (b) mapgen (via arena.json).
 * All radii/heights in Dota units from center. Numbers are DESIGN-FRESH knobs.
 */
export const ARENA = {
  center: [0, 0] as const,
  spawnRadius: 3000,
  rim: { inner: 3200, outer: 3600, z: 600, blocking: true },
  field: { z: 128 },
  moat: { inner: 1900, outer: 2500, bedZ: -80, shallowBand: 250 }, // 600 wide; outer 250 shallow, inner 350 deep
  plateau: { radius: 1400, z: 320, cliffBand: 200 },
  ramps: { count: 5, width: 400 },
  river: { flow: "cw" as const, currentSpeed: 110 },
  slow: { shallowPct: 30 },
  projectile: { waterSpeedPct: 60 },
} as const;

export type Vec2 = readonly [number, number];
export type Zone = "plateau" | "cliff" | "field" | "shallow" | "deep" | "rim";

export function distFromCenter(p: Vec2): number {
  const dx = p[0] - ARENA.center[0];
  const dy = p[1] - ARENA.center[1];
  return Math.sqrt(dx * dx + dy * dy);
}

export function angleOf(p: Vec2): number {
  const a = Math.atan2(p[1] - ARENA.center[1], p[0] - ARENA.center[0]);
  return a < 0 ? a + 2 * Math.PI : a;
}

/** True inside a ramp arc, but only across the moat band it bridges. */
export function isOnRamp(p: Vec2): boolean {
  const r = distFromCenter(p);
  if (r < ARENA.moat.inner || r > ARENA.moat.outer) return false;
  const halfAng = ARENA.ramps.width / 2 / Math.max(r, 1);
  const seg = (2 * Math.PI) / ARENA.ramps.count;
  const a = angleOf(p);
  for (let i = 0; i < ARENA.ramps.count; i++) {
    let d = Math.abs(a - i * seg);
    d = Math.min(d, 2 * Math.PI - d);
    if (d <= halfAng) return true;
  }
  return false;
}

export function zoneAt(p: Vec2): Zone {
  const r = distFromCenter(p);
  if (isOnRamp(p)) return "field"; // dry passable bridge
  const deepOuter = ARENA.moat.outer - ARENA.moat.shallowBand; // 2250
  if (r <= ARENA.plateau.radius) return "plateau";
  if (r <= ARENA.plateau.radius + ARENA.plateau.cliffBand) return "cliff";
  if (r < ARENA.moat.inner) return "field";
  if (r < deepOuter) return "deep";
  if (r < ARENA.moat.outer) return "shallow";
  if (r < ARENA.rim.inner) return "field";
  if (r < ARENA.rim.outer) return "rim";
  return "field";
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * Math.max(0, Math.min(1, t));
}

export function heightAt(p: Vec2): number {
  const r = distFromCenter(p);
  const z = zoneAt(p); // ramp points resolve to "field" → flat field height (analytic; the generator adds the real slope)
  switch (z) {
    case "plateau": return ARENA.plateau.z;
    case "cliff": {
      const t = (r - ARENA.plateau.radius) / ARENA.plateau.cliffBand;
      return lerp(ARENA.plateau.z, ARENA.field.z, t);
    }
    case "deep":
    case "shallow": return ARENA.moat.bedZ;
    case "rim": return ARENA.rim.z;
    default: return ARENA.field.z;
  }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/lib/arenaManifest.ts src/vscripts/lib/__tests__/arenaManifest.test.ts
git commit -m "feat(terrain): arena manifest — concentric zone + height geometry"
```

---

## Task 2: Manifest — river current + water-crossing helpers

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts` (append)
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts` (append)

**Interfaces:**
- Consumes: `ARENA`, `Vec2`, `zoneAt`, `distFromCenter` (Task 1).
- Produces:
  - `currentVectorAt(p: Vec2): Vec2` — tangential clockwise flow in water, `[0,0]` on dry land.
  - `segmentCrossesWater(a: Vec2, b: Vec2): boolean`

- [ ] **Step 1: Write the failing test** (append to the same test file)

```ts
import { currentVectorAt, segmentCrossesWater } from "../arenaManifest";

describe("river flow", () => {
  // Angle 0 sits on ramp 0's center (dry). Probe water at an off-ramp angle.
  const off = (2 * Math.PI) / ARENA.ramps.count / 2;
  const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];

  it("pushes tangentially (clockwise) at current speed, only in water", () => {
    expect(currentVectorAt([1750, 0])).toEqual([0, 0]);              // inner field ring: no flow
    const shallow = atOff(2400);
    const cur = currentVectorAt(shallow);
    expect(Math.hypot(...cur)).toBeCloseTo(ARENA.river.currentSpeed);           // full current speed
    expect(cur[0] * shallow[0] + cur[1] * shallow[1]).toBeCloseTo(0);           // tangential
    expect(shallow[0] * cur[1] - shallow[1] * cur[0]).toBeLessThan(0);          // clockwise
    expect(Math.hypot(...currentVectorAt(atOff(2100)))).toBeCloseTo(ARENA.river.currentSpeed); // deep
  });

  it("detects a shot that crosses the moat", () => {
    expect(segmentCrossesWater([0, 0], [1500, 0])).toBe(false);     // plateau→cliff, no water
    expect(segmentCrossesWater(atOff(3000), [0, 0])).toBe(true);    // off-ramp spawn→center crosses moat
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts -t "river flow"`
Expected: FAIL — `currentVectorAt` / `segmentCrossesWater` not exported.

- [ ] **Step 3: Write minimal implementation** (append to `arenaManifest.ts`)

```ts
/** Clockwise tangent × currentSpeed while in water; zero on dry land. */
export function currentVectorAt(p: Vec2): Vec2 {
  const z = zoneAt(p);
  if (z !== "shallow" && z !== "deep") return [0, 0];
  const dx = p[0] - ARENA.center[0];
  const dy = p[1] - ARENA.center[1];
  const r = Math.hypot(dx, dy) || 1;
  const rx = dx / r;
  const ry = dy / r;
  const s = ARENA.river.currentSpeed;
  return [ry * s, -rx * s]; // rotate radial -90° → clockwise
}

/** Samples a straight segment; true if any sample is in the moat. */
export function segmentCrossesWater(a: Vec2, b: Vec2): boolean {
  const steps = 24;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const z = zoneAt(p);
    if (z === "shallow" || z === "deep") return true;
  }
  return false;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts -t "river flow"`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/lib/arenaManifest.ts src/vscripts/lib/__tests__/arenaManifest.test.ts
git commit -m "feat(terrain): river current vector + water-crossing helpers"
```

---

## Task 3: Manifest — arrow-cliff impact + launch adjust

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts` (append)
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts` (append)

**Interfaces:**
- Consumes: `ARENA`, `Vec2`, `zoneAt`, `heightAt`, `segmentCrossesWater` (Tasks 1–2).
- Produces:
  - `arrowCliffImpact(origin: Vec2, dir: Vec2, range: number): number | null` — distance along `dir` to the first uphill cliff/rim wall the arrow hits, else `null`. `dir` must be a unit vector.
  - `terrainLaunchAdjust(params: { origin: Vec2; dir: Vec2; range: number; speed: number }): { speed: number; distance: number }`

- [ ] **Step 1: Write the failing test** (append)

```ts
import { arrowCliffImpact, terrainLaunchAdjust } from "../arenaManifest";

describe("arrow vs terrain", () => {
  // Angle 0 is ramp 0's center (dry); use an off-ramp angle for in-water probes.
  const off = (2 * Math.PI) / ARENA.ramps.count / 2;
  const atOff = (r: number): [number, number] => [r * Math.cos(off), r * Math.sin(off)];

  it("blocks a field→plateau shot at the cliff, not a plateau→plateau shot", () => {
    // from the inner field ring toward center: hits the plateau cliff (uphill)
    const hit = arrowCliffImpact([1750, 0], [-1, 0], 800);
    expect(hit).not.toBeNull();
    expect(hit!).toBeLessThan(800);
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
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts -t "arrow vs terrain"`
Expected: FAIL — helpers not exported.

- [ ] **Step 3: Write minimal implementation** (append to `arenaManifest.ts`)

```ts
const ARROW_CLEARANCE = 100; // arrows fly ~100u above ground; a wall taller than this blocks

/** First uphill cliff/rim the arrow path hits, as distance along dir; else null. */
export function arrowCliffImpact(origin: Vec2, dir: Vec2, range: number): number | null {
  const launchZ = heightAt(origin);
  const steps = Math.max(8, Math.floor(range / 50));
  for (let i = 1; i <= steps; i++) {
    const dist = (range * i) / steps;
    const p: Vec2 = [origin[0] + dir[0] * dist, origin[1] + dir[1] * dist];
    const z = zoneAt(p);
    if ((z === "cliff" || z === "rim") && heightAt(p) > launchZ + ARROW_CLEARANCE) {
      return dist;
    }
  }
  return null;
}

/** Launch-time terrain effects: clamp range at a cliff, slow speed over water. */
export function terrainLaunchAdjust(params: {
  origin: Vec2; dir: Vec2; range: number; speed: number;
}): { speed: number; distance: number } {
  const { origin, dir, range, speed } = params;
  const cliff = arrowCliffImpact(origin, dir, range);
  const distance = cliff ?? range;
  const end: Vec2 = [origin[0] + dir[0] * distance, origin[1] + dir[1] * distance];
  const wet = segmentCrossesWater(origin, end);
  const adjSpeed = wet ? speed * (ARENA.projectile.waterSpeedPct / 100) : speed;
  return { speed: adjSpeed, distance };
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts`
Expected: PASS (whole file, all describe blocks).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/lib/arenaManifest.ts src/vscripts/lib/__tests__/arenaManifest.test.ts
git commit -m "feat(terrain): arrow-cliff impact + launch adjust (water drag + range clamp)"
```

---

## Task 4: Export manifest to `mapgen/arena.json`

**Files:**
- Create: `scripts/export-arena.ts`
- Create (generated, committed): `mapgen/arena.json`
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts` (append a shape guard)

**Interfaces:**
- Consumes: `ARENA` (Task 1).
- Produces: `mapgen/arena.json` — the terrain-generation plan's input contract.

- [ ] **Step 1: Write the failing test** (append — guards the exported shape the Python generator will rely on)

```ts
describe("arena.json export contract", () => {
  it("ARENA exposes the fields the terrain generator consumes", () => {
    expect(ARENA.plateau.radius).toBeGreaterThan(0);
    expect(ARENA.moat.outer).toBeGreaterThan(ARENA.moat.inner);
    expect(ARENA.rim.outer).toBeGreaterThan(ARENA.rim.inner);
    expect(ARENA.ramps.count).toBeGreaterThanOrEqual(1);
    expect(ARENA.spawnRadius).toBeGreaterThan(ARENA.moat.outer);
    expect(ARENA.spawnRadius).toBeLessThan(ARENA.rim.inner);
  });
});
```

- [ ] **Step 2: Run test to verify it fails or passes**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts -t "export contract"`
Expected: PASS (these are invariants on Task-1 constants; if any fails, fix the constant). This guards against future edits breaking the generator contract.

- [ ] **Step 3: Write the export script**

```ts
// scripts/export-arena.ts
// Writes mapgen/arena.json from the single-source-of-truth ARENA manifest.
// Run: bun run scripts/export-arena.ts
import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { ARENA } from "../src/vscripts/lib/arenaManifest";

const out = resolve(import.meta.dir, "../mapgen/arena.json");
writeFileSync(out, JSON.stringify(ARENA, null, 2) + "\n");
console.log(`wrote ${out}`);
```

- [ ] **Step 4: Generate the file and verify**

Run: `bun run scripts/export-arena.ts`
Expected: prints `wrote .../mapgen/arena.json`.
Run: `cat mapgen/arena.json` — confirm it contains `"plateau"`, `"moat"`, `"ramps"`.

- [ ] **Step 5: Commit**

```bash
git add scripts/export-arena.ts mapgen/arena.json src/vscripts/lib/__tests__/arenaManifest.test.ts
git commit -m "feat(terrain): export ARENA manifest to mapgen/arena.json (generator contract)"
```

---

## Task 5: `modifier_in_water` — slow + current push

**Files:**
- Create: `src/vscripts/modifiers/modifier_in_water.ts`

**Interfaces:**
- Consumes: `ARENA`, `currentVectorAt`, `Vec2` (Tasks 1–2); `BaseModifier`, `registerModifier` from `../lib/dota_ts_adapter`.
- Produces: modifier registered as `"modifier_in_water"` (added/removed by the tracker in Task 7).

Note: no vitest — the gate is `bun run build`. Behavior verified on the VM later.

- [ ] **Step 1: Write the modifier**

```ts
// src/vscripts/modifiers/modifier_in_water.ts
import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import { ARENA, currentVectorAt } from "../lib/arenaManifest";

const THINK = 0.2;

/**
 * Applied by modifier_terrain_tracker while a hero stands in the river moat.
 * -shallowPct move speed, plus a gentle clockwise current that nudges the
 * hero along the ring each think (server-side SetAbsOrigin — kept small to
 * avoid prediction desync).
 */
@registerModifier()
export class modifier_in_water extends BaseModifier {
  DeclareFunctions(): ModifierFunction[] {
    return [ModifierFunction.MOVESPEED_BONUS_PERCENTAGE];
  }

  GetModifierMoveSpeedBonus_Percentage(): number {
    return -ARENA.slow.shallowPct;
  }

  OnCreated(): void {
    if (IsServer()) this.StartIntervalThink(THINK);
  }

  OnIntervalThink(): void {
    if (!IsServer()) return;
    const parent = this.GetParent();
    const p = parent.GetAbsOrigin();
    const [vx, vy] = currentVectorAt([p.x, p.y]);
    if (vx === 0 && vy === 0) return;
    const np = (p + (Vector(vx, vy, 0) * THINK)) as Vector;
    parent.SetAbsOrigin(np);
  }

  IsHidden(): boolean { return true; }
  IsPurgable(): boolean { return false; }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `bun run build`
Expected: build succeeds (tstl + panorama). Fix any type errors (e.g. `ModifierFunction`/`Vector` come from `@moddota/dota-lua-types`, already global in this project).

- [ ] **Step 3: Commit**

```bash
git add src/vscripts/modifiers/modifier_in_water.ts
git commit -m "feat(terrain): modifier_in_water — river slow + clockwise current"
```

---

## Task 6: `modifier_high_ground` — plateau vision bonus

**Files:**
- Create: `src/vscripts/modifiers/modifier_high_ground.ts`

**Interfaces:**
- Consumes: `BaseModifier`, `registerModifier` from `../lib/dota_ts_adapter`.
- Produces: modifier registered as `"modifier_high_ground"` (toggled by the tracker in Task 7).

- [ ] **Step 1: Write the modifier**

```ts
// src/vscripts/modifiers/modifier_high_ground.ts
import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

const HIGH_GROUND_VISION_BONUS = 300;

/**
 * Applied by modifier_terrain_tracker while a hero stands on the central
 * plateau. Backstop for the flat placeholder map (real elevation makes the
 * engine block uphill sight natively once terrain is generated); this grants
 * a bonus vision radius so the king-of-hill reads even before that.
 * Uses direct setters + revert on destroy (same pattern as item_vision_gem).
 */
@registerModifier()
export class modifier_high_ground extends BaseModifier {
  private savedDay = 0;
  private savedNight = 0;

  OnCreated(): void {
    if (!IsServer()) return;
    const h = this.GetParent();
    this.savedDay = h.GetDayTimeVisionRange();
    this.savedNight = h.GetNightTimeVisionRange();
    h.SetDayTimeVisionRange(this.savedDay + HIGH_GROUND_VISION_BONUS);
    h.SetNightTimeVisionRange(this.savedNight + HIGH_GROUND_VISION_BONUS);
  }

  OnDestroy(): void {
    if (!IsServer()) return;
    const h = this.GetParent();
    h.SetDayTimeVisionRange(this.savedDay);
    h.SetNightTimeVisionRange(this.savedNight);
  }

  IsHidden(): boolean { return true; }
  IsPurgable(): boolean { return false; }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `bun run build`
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/vscripts/modifiers/modifier_high_ground.ts
git commit -m "feat(terrain): modifier_high_ground — plateau vision bonus"
```

---

## Task 7: `modifier_terrain_tracker` — per-hero zone brain

**Files:**
- Create: `src/vscripts/modifiers/modifier_terrain_tracker.ts`

**Interfaces:**
- Consumes: `zoneAt` (Task 1); `modifier_in_water` (Task 5), `modifier_high_ground` (Task 6) by string name; `BaseModifier`, `registerModifier`.
- Produces: modifier registered as `"modifier_terrain_tracker"` (attached by the system in Task 8).

- [ ] **Step 1: Write the modifier**

```ts
// src/vscripts/modifiers/modifier_terrain_tracker.ts
import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";
import { zoneAt } from "../lib/arenaManifest";

const THINK = 0.2;

/**
 * One hidden per-hero brain: polls the hero's zone every THINK seconds and
 * toggles the terrain effect modifiers on transitions. Centralizing the
 * enter/leave logic here keeps modifier_in_water / modifier_high_ground dumb.
 */
@registerModifier()
export class modifier_terrain_tracker extends BaseModifier {
  OnCreated(): void {
    if (IsServer()) this.StartIntervalThink(THINK);
  }

  OnIntervalThink(): void {
    if (!IsServer()) return;
    const h = this.GetParent();
    const p = h.GetAbsOrigin();
    const z = zoneAt([p.x, p.y]);
    this.toggle(h, "modifier_in_water", z === "shallow" || z === "deep");
    this.toggle(h, "modifier_high_ground", z === "plateau");
  }

  private toggle(h: CDOTA_BaseNPC, name: string, want: boolean): void {
    const has = h.HasModifier(name);
    if (want && !has) {
      h.AddNewModifier(h, undefined, name, {});
    } else if (!want && has) {
      h.RemoveModifierByName(name);
    }
  }

  IsHidden(): boolean { return true; }
  IsPurgable(): boolean { return false; }
}
```

- [ ] **Step 2: Verify it compiles**

Run: `bun run build`
Expected: build succeeds.

- [ ] **Step 3: Commit**

```bash
git add src/vscripts/modifiers/modifier_terrain_tracker.ts
git commit -m "feat(terrain): modifier_terrain_tracker — per-hero zone poll + effect toggle"
```

---

## Task 8: `TerrainZones` system + GameMode wiring

**Files:**
- Create: `src/vscripts/systems/terrainZones.ts`
- Modify: `src/vscripts/GameMode.ts`

**Interfaces:**
- Consumes: `modifier_terrain_tracker` (Task 7) by name; `ListenToGameEvent`, `EntIndexToHScript` (globals).
- Produces: `class TerrainZones` (constructed in GameMode) — attaches the tracker to every real hero on spawn.

- [ ] **Step 1: Write the system** (mirrors `systems/autoLevel.ts`)

```ts
// src/vscripts/systems/terrainZones.ts
/**
 * Attaches modifier_terrain_tracker to every real hero on spawn (first spawn,
 * respawn, and class-swap), so river/high-ground effects apply. Uses
 * npc_spawned + IsRealHero — covers bots, and never touches
 * GetSelectedHeroEntity (nil for fake-client bots).
 */
export class TerrainZones {
  constructor() {
    if (!IsServer()) return;
    ListenToGameEvent("npc_spawned", event => this.onSpawn(event), undefined);
  }

  private onSpawn(event: NpcSpawnedEvent): void {
    const unit = EntIndexToHScript(event.entindex) as CDOTA_BaseNPC | undefined;
    if (!unit || !unit.IsRealHero()) return;
    if (!unit.HasModifier("modifier_terrain_tracker")) {
      unit.AddNewModifier(unit, undefined, "modifier_terrain_tracker", {});
    }
  }
}
```

- [ ] **Step 2: Wire into GameMode** — add the 3 modifier imports next to the existing modifier imports (near `src/vscripts/GameMode.ts:63-65`):

```ts
import "./modifiers/modifier_terrain_tracker";
import "./modifiers/modifier_in_water";
import "./modifiers/modifier_high_ground";
```

Add the system import next to the other `systems/` imports (near line 15):

```ts
import { TerrainZones } from "./systems/terrainZones";
```

Construct it alongside the other system fields (near `src/vscripts/GameMode.ts:98`, where `private autoLevel = new AutoLevel();` is):

```ts
  private terrainZones = new TerrainZones();
```

- [ ] **Step 3: Verify it compiles**

Run: `bun run build`
Expected: build succeeds; no unused-import or type errors.

- [ ] **Step 4: Run the full unit suite** (nothing broke)

Run: `bun run test`
Expected: PASS (all existing + new arenaManifest tests).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/systems/terrainZones.ts src/vscripts/GameMode.ts
git commit -m "feat(terrain): TerrainZones system — attach zone tracker on hero spawn"
```

---

## Task 9: Route the 4 damaging arrows through `terrainLaunchAdjust`

**Files:**
- Modify: `src/vscripts/abilities/archer_arrow.ts`
- Modify: `src/vscripts/abilities/archer_spread_shot.ts`
- Modify: `src/vscripts/abilities/archer_sniper_shot.ts`
- Modify: `src/vscripts/abilities/archer_explosive_arrow.ts`

**Interfaces:**
- Consumes: `terrainLaunchAdjust` (Task 3).
- Produces: nothing new — each ability now launches with water-slowed speed and cliff-clamped distance, and reports the adjusted speed to `trackArrowLaunch`.

**Pattern (apply the same shape to each ability's `OnSpellStart`, adapting variable names to the file).** For `archer_arrow.ts`, the launch block becomes:

- [ ] **Step 1: Edit `archer_arrow.ts`** — add the import and adjust the launch.

Add import at top:
```ts
import { terrainLaunchAdjust } from "../lib/arenaManifest";
```

Replace the projectile launch + track section (currently `src/vscripts/abilities/archer_arrow.ts:15-31`) with:
```ts
    const baseSpeed = this.GetSpecialValueFor("speed") * arrowSpeedBuff.consume(caster.entindex());
    const range = this.GetSpecialValueFor("range");
    const adj = terrainLaunchAdjust({
      origin: [origin.x, origin.y],
      dir: [dir.x, dir.y],
      range,
      speed: baseSpeed,
    });
    ProjectileManager.CreateLinearProjectile({
      Ability: this,
      Source: caster,
      EffectName: "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
      vSpawnOrigin: (origin + dir * 60) as Vector,
      fDistance: adj.distance,
      fStartRadius: 70,
      fEndRadius: 70,
      vVelocity: (dir * adj.speed) as Vector,
      iUnitTargetTeam: UnitTargetTeam.ENEMY,
      iUnitTargetType: UnitTargetType.HERO,
      bProvidesVision: true,
      iVisionRadius: 200,
    });
    trackArrowLaunch({ ability: this, caster, abilityName: "archer_arrow", origin, dir, radius: 70, speed: adj.speed });
```

- [ ] **Step 2: Edit the other three abilities the same way**

For `archer_spread_shot.ts`, `archer_sniper_shot.ts`, `archer_explosive_arrow.ts`: add the `terrainLaunchAdjust` import, and for each arrow they launch, compute `adj = terrainLaunchAdjust({ origin, dir, range, speed })` from that arrow's own `dir`/`range`/`speed`, then feed `adj.distance` into `fDistance`, `dir * adj.speed` into `vVelocity`, and `adj.speed` into that arrow's `trackArrowLaunch` call. `archer_spread_shot` fires multiple arrows — apply per-arrow inside its existing loop, using each arrow's direction.

(Read each file first: their spawn origin, per-arrow `dir`, the special values they read for `speed`/`range`, and where `trackArrowLaunch` is called. The transform is mechanical — swap the fixed speed/distance for the `adj` values.)

- [ ] **Step 3: Verify it compiles**

Run: `bun run build`
Expected: build succeeds.

- [ ] **Step 4: Run the unit suite**

Run: `bun run test`
Expected: PASS (no regressions; arrow logic itself is unit-test-free but the manifest fns it calls are covered).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/abilities/archer_arrow.ts src/vscripts/abilities/archer_spread_shot.ts src/vscripts/abilities/archer_sniper_shot.ts src/vscripts/abilities/archer_explosive_arrow.ts
git commit -m "feat(terrain): arrows drag over water + clamp at cliffs via terrainLaunchAdjust"
```

---

## Task 10: Extend the VM smoke test with terrain assertions

**Files:**
- Modify: `scripts/vm-smoke.ps1`

**Interfaces:**
- Consumes: the running e2e bot match (existing `archer_wars_e2e 1` flow).
- Produces: added console-scan assertions that bots aren't stuck in water and no terrain script errors fired.

Note: this task only runs meaningfully on the Windows GPU VM (per the repo's testing tier 2). On Mac, the edit is authored and committed; execution is deferred to a VM run.

- [ ] **Step 1: Read the current smoke script**

Run: `cat scripts/vm-smoke.ps1`
Identify where it scans `console.log` for script errors and the `[E2E]` win marker.

- [ ] **Step 2: Add terrain-specific scan lines**

Append to the existing console-scan/assertion section (adapt to the script's actual variable for the log path and its failure-throw pattern):
```powershell
# Terrain layer: no modifier/zone script errors, and the e2e match still reaches a winner
if ($log -match "modifier_terrain_tracker|modifier_in_water|modifier_high_ground" -and $log -match "Script Error") {
    throw "Terrain modifier script error detected in console.log"
}
if ($log -notmatch "\[E2E\]") {
    throw "E2E win marker missing — bots may be stuck (check river/ramp pathing)"
}
```

- [ ] **Step 3: Commit** (execution deferred to the VM)

```bash
git add scripts/vm-smoke.ps1
git commit -m "test(terrain): VM smoke asserts no terrain script errors + E2E still wins"
```

---

## Post-plan: what this delivers and what's next

**Delivered (works on today's flat map, Mac-testable):**
- River slow, clockwise current, projectile water-drag, arrow-blocking cliffs, and high-ground vision — all driven by the analytic manifest, no terrain geometry required.
- `mapgen/arena.json` — the contract the terrain generator will match.

**Explicitly NOT in this plan (separate spike-first plan):**
- The procedural terrain **geometry** (Track A in the design spec): heightmap→mesh, water plane, ramp slopes, navmesh blocking in `mapgen/genmap.py`. That work starts with the feasibility spike (can `resourcecompiler` accept synthesized Source 2 geometry?) and cannot be TDD-planned until the spike proves the pipeline. Blocked also on **E1** (real seed `.vmap` not yet committed).
- Once terrain lands, `heightAt` in the generator and the runtime already agree (same manifest), so the visual map and the native fog/minimap light up with no gameplay-code changes.
