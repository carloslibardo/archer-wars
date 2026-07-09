# War3 Map Fidelity Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the arena boundary as a rectangular War3-style forest clearing with dense tree walls and ruins that block arrows + vision, keeping existing interior gameplay (moat/plateau/mounts) intact.

**Architecture:** `src/vscripts/lib/arenaManifest.ts` is the single source of truth (pure data + geometry, unit-tested on Mac, exported to `mapgen/arena.json` which the python mesh/minimap/tree pipeline reads). The arena boundary changes from a circle (`MAX_PLAY_RADIUS` + `clampToArena` scale-to-circle) to an axis-aligned box (`PLAY_HALF_EXTENTS` + box clamp). Ruins are a new `ruins[]` blocker list emitted into `arena.json` by a new `mapgen/ruins.py` (modeled on `trees.py`), consumed at runtime by an extended `terrainLaunchAdjust` (arrow block) and a vision blocker. The camera bound is already an axis-aligned box (`SetCameraBoundsForPlayers` with symmetric `±ARENA.cameraBound` at `GameMode.ts:350`), so it only needs the value re-derived.

**Tech Stack:** TypeScriptToLua (`src/vscripts`), Python 3 mapgen (`mapgen/`), Vitest (`bunx vitest run`), `npx tsc --noEmit` + `npx tstl` for the Lua emit. Map compile + visual verification are Windows-VM-only (`scripts/vm.sh`).

## Global Constraints

- Allowed local-Mac ops ONLY: `npx tsc --noEmit -p src/vscripts/tsconfig.json`, `npx tstl --project src/vscripts/tsconfig.json`, `bunx vitest run`, `python3` mapgen unit tests. Everything else (map compile, in-client visual, quality gate) runs on the VM via `scripts/vm.sh`.
- `arenaManifest.ts` is pure — NO game API (`GameRules`, `Entities`, `Timers`, `CDOTA*`). It must keep unit-testing on Mac.
- After ANY change to the `ARENA` constant, regenerate `mapgen/arena.json` from it and update the "arena.json export contract" test at `src/vscripts/lib/__tests__/arenaManifest.test.ts:136`. TS and python must read the same numbers.
- Keep a scalar `MAX_PLAY_RADIUS` compatibility export (= min half-extent) so consumers that still need a scalar (spawn-ring default) don't break in one commit.
- Determinism in mapgen: no `random` module, no wall-clock — spatial-hash seeded by a fixed constant, same as `trees.py` (`seed=1337`).
- TSTL rules: `Math.floor` not `math.floor`; no `-1` sentinels for handles (use `undefined`).
- Ruins use STOCK Dota props already in precache (mirror `trees.py`'s `tree_oak_00.vmdl`) — no custom 3D models.

## Phasing

- **Phase 1 (Tasks 1–5):** Rectangular boundary. Box clamp, camera, spawn-ring fit, dense rectangular tree wall, arena.json + minimap regen. Interior (moat/plateau/mounts) untouched. Delivers the boxy War3 silhouette.
- **Phase 2 (Tasks 6–9):** Ruins as line-of-sight cover. New `ruins.py` + `arena.json` `ruins[]`, arrow-vs-ruin block in `terrainLaunchAdjust`, vision blockers, runtime prop spawn.
- **Phase 3 (Task 10, GATED — do NOT start without Carlos's explicit go):** Full War3-flat — remove moat/water/plateau/mounts. Destructive; reverses jul07 playtest asks. Left as a stub task with its blast radius enumerated.

---

## Phase 1 — Rectangular boundary

### Task 1: Box play-boundary geometry in arenaManifest

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts` (the `ARENA` const, `MAX_PLAY_RADIUS`, `clampToArena`)
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `ARENA.play: { halfWidth: number; halfHeight: number }` — the rectangular play boundary (start square: `halfWidth = halfHeight = 4300`, = old `rim.inner`, so Phase 1 is shape-only, no size change).
  - `MAX_PLAY_RADIUS: number` — kept, now `= Math.min(ARENA.play.halfWidth, ARENA.play.halfHeight)`.
  - `clampToArena(p: Vec2): { x: number; y: number; clamped: boolean }` — unchanged signature, box semantics: clamp each axis to `[center - half, center + half]`.

- [ ] **Step 1: Write the failing test**

```ts
// in arenaManifest.test.ts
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
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts`
Expected: FAIL — `ARENA.play` undefined / circular clamp scales both axes.

- [ ] **Step 3: Implement the box geometry**

Add to the `ARENA` object (keep existing `center`, `spawnRadius`, `rim`, `field`, `moat`, `plateau`, `mounts`, `ramps`, `hillocks`, `cameraBound`, `river`, `slow`, `projectile`):

```ts
  // Rectangular play boundary (War3-fidelity 2026-07-09). Square at rim.inner
  // for Phase 1 (shape-only). Interior bands (moat/plateau/mounts) unchanged.
  play: { halfWidth: 4300, halfHeight: 4300 },
```

Replace `MAX_PLAY_RADIUS` and `clampToArena`:

```ts
/** Largest circle that fits inside the box — kept for the few consumers that
 * still take a scalar radius (e.g. the inscribed spawn ring). */
export const MAX_PLAY_RADIUS = Math.min(ARENA.play.halfWidth, ARENA.play.halfHeight);

/** Pure clamp: clamps `p` to the axis-aligned play box; `clamped` flags a move. */
export function clampToArena(p: Vec2): { x: number; y: number; clamped: boolean } {
  const minX = ARENA.center[0] - ARENA.play.halfWidth;
  const maxX = ARENA.center[0] + ARENA.play.halfWidth;
  const minY = ARENA.center[1] - ARENA.play.halfHeight;
  const maxY = ARENA.center[1] + ARENA.play.halfHeight;
  const cx = Math.min(maxX, Math.max(minX, p[0]));
  const cy = Math.min(maxY, Math.max(minY, p[1]));
  return { x: cx, y: cy, clamped: cx !== p[0] || cy !== p[1] };
}
```

- [ ] **Step 4: Run tests to verify pass**

Run: `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts`
Expected: PASS (new + existing). If an existing test asserted the old circular-clamp nearest-point behavior, update it to box semantics.

- [ ] **Step 5: Typecheck + Lua emit**

Run: `npx tsc --noEmit -p src/vscripts/tsconfig.json && npx tstl --project src/vscripts/tsconfig.json`
Expected: exit 0.

- [ ] **Step 6: Commit**

```bash
git add src/vscripts/lib/arenaManifest.ts src/vscripts/lib/__tests__/arenaManifest.test.ts
git commit -m "feat(map): rectangular play-box clampToArena (Phase 1 Task 1)"
```

### Task 2: Re-derive camera bound + verify mapBounds uses the box

**Files:**
- Modify: `src/vscripts/GameMode.ts:345-351` (camera bound apply)
- Modify: `src/vscripts/lib/arenaManifest.ts` (`cameraBound` → per-axis if width ≠ height; Phase 1 square keeps scalar)
- Test: `src/vscripts/systems/__tests__/mapBounds.test.ts` (already imports `clampToArena` — confirm box)

**Interfaces:**
- Consumes: `ARENA.play`, `clampToArena` (Task 1).
- Produces: camera bound derived from `ARENA.play` half-extents, not a hand-set scalar.

- [ ] **Step 1: Write the failing test**

```ts
// mapBounds.test.ts — box leash behavior
it("snaps a hero past the box edge back onto the box", () => {
  const c = clampToArena([ARENA.play.halfWidth + 300, 100]);
  expect(c.clamped).toBe(true);
  expect(c.x).toBeCloseTo(ARENA.play.halfWidth);
});
```

- [ ] **Step 2: Run to verify** — `bunx vitest run src/vscripts/systems/__tests__/mapBounds.test.ts` (PASS once Task 1 landed; this test documents intent).

- [ ] **Step 3: Derive the camera bound from the box.** In `arenaManifest.ts`, keep `cameraBound` but assert its relationship in the export-contract test (Task 4); confirm `GameMode.ts:350-351` reads `ARENA.cameraBound` for both axes. For the Phase 1 square, no code change to GameMode is required — add a comment noting that a non-square Phase 3 needs `SetCameraBoundsForPlayers(ids, Vector(-bx,-by,0), Vector(bx,by,0))` with separate `bx/by`.

```ts
// GameMode.ts near line 350 — annotate:
const b = ARENA.cameraBound; // symmetric box; Phase 3 non-square -> split bx/by
```

- [ ] **Step 4: Typecheck + emit + commit**

Run: `npx tsc --noEmit -p src/vscripts/tsconfig.json && npx tstl --project src/vscripts/tsconfig.json`
```bash
git add src/vscripts/GameMode.ts src/vscripts/lib/arenaManifest.ts src/vscripts/systems/__tests__/mapBounds.test.ts
git commit -m "feat(map): camera bound derives from play box; box leash test (Phase 1 Task 2)"
```

### Task 3: Fit the FFA spawn ring inside the box + derive vm-buildmap CLI from manifest

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts` (`spawnRadius` note: must be `<= MAX_PLAY_RADIUS - margin`)
- Modify: `scripts/vm-buildmap.ps1:30` (`--spawns 10 --radius 3000` — derive from manifest)
- Modify: `mapgen/genmap.py` (accept spawn radius/count from arena.json instead of only CLI)
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts` (spawn ring fits inside box)

**Interfaces:**
- Consumes: `ARENA.play`, `MAX_PLAY_RADIUS`.
- Produces: `arena.json` carries `spawnRadius` + spawn count; `genmap.py`/`vm-buildmap.ps1` read them; runtime `spawnPositions.ts` already uses `ARENA.spawnRadius` + `ringPosition` (no change needed — verify the ring stays inside the box).

- [ ] **Step 1: Write the failing test**

```ts
it("keeps the whole spawn ring inside the play box", () => {
  // inscribed circle must fit with a margin so heroes don't spawn on the wall
  expect(ARENA.spawnRadius).toBeLessThanOrEqual(MAX_PLAY_RADIUS - 200);
});
```

- [ ] **Step 2: Run to verify** — `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts`. If `spawnRadius` (3800) > `MAX_PLAY_RADIUS - 200` (4100), it PASSES already at square size; keep the test as a guard for Phase 3 shrink. If it fails, lower `spawnRadius`.

- [ ] **Step 3: Derive the CLI from the manifest.** In `mapgen/genmap.py`, default `--radius`/`--spawns` from `arena.json` (`spawnRadius`, spawn count) rather than requiring the caller to pass matching numbers; in `scripts/vm-buildmap.ps1:30`, drop the hardcoded `--radius 3000` (let genmap read arena.json) and keep `--spawns` only if genmap can't infer count. Add a comment at both sites: "spawn geometry is derived from arena.json — do not hand-pass divergent numbers."

- [ ] **Step 4: Python + TS tests + commit**

Run: `python3 -m pytest mapgen/test_genmap.py -q` and `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts`
```bash
git add src/vscripts/lib/arenaManifest.ts scripts/vm-buildmap.ps1 mapgen/genmap.py
git commit -m "feat(map): spawn ring fits the box; genmap spawn geometry from arena.json (Phase 1 Task 3)"
```

### Task 4: Regenerate arena.json + update the export-contract test

**Files:**
- Modify: `mapgen/arena.json` (regenerated from `ARENA`)
- Modify: `src/vscripts/lib/__tests__/arenaManifest.test.ts:136` ("arena.json export contract")

**Interfaces:**
- Consumes: the final `ARENA` shape from Tasks 1–3.
- Produces: `arena.json` with `play: {halfWidth, halfHeight}` and any derived spawn fields; the contract test asserts `arena.json` mirrors `ARENA`.

- [ ] **Step 1: Read the current contract test** to see how it compares (likely a deep-equal of a subset of `ARENA` against the parsed `arena.json`). Extend it to include the new `play` block.

- [ ] **Step 2: Write/adjust the failing assertion**

```ts
it("arena.json mirrors ARENA.play", () => {
  const j = JSON.parse(readFileSync(join(__dirname, "../../../../mapgen/arena.json"), "utf8"));
  expect(j.play).toEqual({ halfWidth: ARENA.play.halfWidth, halfHeight: ARENA.play.halfHeight });
});
```

- [ ] **Step 3: Regenerate arena.json.** Use the repo's existing export path (the same mechanism that produced the current `arena.json` — check `arenaManifest.test.ts` header comment / any `scripts/export-arena*.ts`; if none, the contract test itself documents the shape — hand-write the `play` block into `arena.json` to match `ARENA`). Run the contract test to confirm parity.

- [ ] **Step 4: Run all arena + mapgen tests**

Run: `bunx vitest run src/vscripts/lib && python3 -m pytest mapgen -q`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add mapgen/arena.json src/vscripts/lib/__tests__/arenaManifest.test.ts
git commit -m "feat(map): regen arena.json with play box + contract test (Phase 1 Task 4)"
```

### Task 5: Dense rectangular tree wall

**Files:**
- Modify: `mapgen/trees.py` (add a rectangular-perimeter belt band; keep existing ring bands OR gate them behind interior toggle)
- Test: `mapgen/test_trees.py`

**Interfaces:**
- Consumes: `arena.json` `play` block.
- Produces: `place_trees(arena, seed=1337)` also emits a dense perimeter belt hugging the rectangular boundary (inside `play.halfWidth/halfHeight`, outside the spawn ring), so the boundary reads as a solid forest wall with no visible void.

- [ ] **Step 1: Write the failing test**

```python
def test_perimeter_belt_hugs_the_box():
    arena = json.load(open(os.path.join(os.path.dirname(__file__), "arena.json")))
    trees = place_trees(arena)
    hw, hh = arena["play"]["halfWidth"], arena["play"]["halfHeight"]
    # some trees must sit in the outer 400u band on each edge
    near_edge = [t for t in trees if abs(abs(t[0]) - hw) < 400 or abs(abs(t[1]) - hh) < 400]
    assert len(near_edge) > 20
    # none outside the box
    assert all(abs(t[0]) <= hw and abs(t[1]) <= hh for t in trees)
```

- [ ] **Step 2: Run to verify fail** — `python3 -m pytest mapgen/test_trees.py::test_perimeter_belt_hugs_the_box -q` → FAIL.

- [ ] **Step 3: Add the rectangular belt.** Add a `_box_perimeter_band(arena, inset, spacing, seed, tag)` helper modeled on `_ring_band` — walk the 4 edges at `spacing`, place a tree per slot with the same deterministic `_hash` jitter, skip slots inside the spawn-ring keep-out. Call it from `place_trees` alongside the existing bands.

- [ ] **Step 4: Run tests** — `python3 -m pytest mapgen/test_trees.py -q` → PASS.

- [ ] **Step 5: Commit**

```bash
git add mapgen/trees.py mapgen/test_trees.py
git commit -m "feat(map): dense rectangular tree-wall perimeter belt (Phase 1 Task 5)"
```

### Task 5.5: Rectangular rim MESH (box wall, not circle) — coherence fix

**Why (found in Phase 1 review 2026-07-09):** Tasks 1–5 boxed the *clamp*, *camera*, and *tree wall*, but `heightAt`/`zoneAt`/`arrowCliffImpact` (TS) and `height_at` (py) / `terrain.py` / `gen_minimap.py` still draw the rim wall **radially** (`r = sqrt(x²+y²)`, wall at `rim.inner..rim.outer`). Result: a circular wall inside a square tree box. The diagonal wedges between the circle (r≤4300) and the box corners (r up to 6082) become flat-field on the clamp but `rim.z=600` **high-ground perch** in the mesh — the exact void-camp the leash exists to kill (`mapBounds.ts` comment), reopened in 4 corners. It also won't *look* rectangular. Fix: convert the OUTER rim band from radial to box-edge (Chebyshev), keyed off `ARENA.play`. Interior (plateau/moat/mounts, all at small `r`, inscribed well inside the box) stays radial and untouched.

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts` (`heightAt` tail, `zoneAt` tail; add `boxEdgeInset` helper)
- Modify: `mapgen/mesh_heights.py` (`height_at` tail; mirror helper)
- Modify: `mapgen/terrain.py` (rim-band branch ~line 167)
- Modify: `mapgen/gen_minimap.py` (draw a box rim rectangle instead of rings)
- Modify: `mapgen/trees.py` (`_box_perimeter_band` — close the ~250u corner gaps, Finding 2)
- Modify: `mapgen/arena.json` (regen — no ARENA field change, but re-export for safety)
- Test: `arenaManifest.test.ts`, `mapgen/test_mesh_heights.py`, `mapgen/test_terrain.py`, `mapgen/test_trees.py`

**Interfaces / geometry:**
- `boxEdgeInset(p)` = `min(play.halfWidth - |x-cx|, play.halfHeight - |y-cy|)`. Positive inside the box, negative outside, magnitude = distance to nearest wall. Wall thickness `W = rim.outer - rim.inner` (200).
- Height tail (replace the radial `if r < rim.inner … return rim.z`):
  1. `mh = mountHeightAt(p); if mh != null return mh` (mounts unchanged, all inside box)
  2. `inset = boxEdgeInset(p)`
  3. `inset >= 0` → `field.z` (flat clearing — the whole box interior)
  4. `-W < inset < 0` → `lerp(field.z, rim.z, -inset / W)` (box wall band just outside the play box)
  5. else → `rim.z` (beyond the wall)
  This keeps the wall base exactly at the play-box edge (= `MAX_PLAY_RADIUS` leash), mirroring the old radial rim.inner/outer relationship — leash still lands players at the wall base.
- Zone tail (replace `if r < rim.inner return "field"; return "rim"`): `boxEdgeInset(p) >= 0 ? "field" : "rim"`.
- `arrowCliffImpact`/`terrainLaunchAdjust` need NO change — they read `zoneAt`/`heightAt`, so arrows now stop at the rectangular wall automatically.
- **Mirror invariant:** `heightAt` (TS) and `height_at` (py) must stay band-for-band identical; update the export/contract test accordingly.

- [ ] **Step 1: Failing tests** — the key regression guard: a diagonal point inside the box on both axes but *outside the old circle* (e.g. `[4000, 4000]`, r≈5657) must be `zoneAt` `"field"` and `heightAt` `field.z` (flat clearing, NOT a `rim.z` perch). A point just past an axis edge (`[4310, 0]`) must be `"rim"` and rising. A corner just outside (`[4400, 4400]`) must be `"rim"`. Mirror the same assertions in `test_mesh_heights.py`. Tree test: assert trees present in each of the 4 outer corner regions (no gap).
- [ ] **Step 2: Run → FAIL** (radial rim classifies `[4000,4000]` as `rim`/`600`).
- [ ] **Step 3: Implement** the box-edge tail in TS + py + terrain.py + minimap + close tree corners. Keep TSTL rules (`Math.floor`, no handle sentinels). `arenaManifest.ts` stays pure.
- [ ] **Step 4: Regen + full gate** — `bun run scripts/export-arena.ts`; then `bunx vitest run src/vscripts/lib src/vscripts/systems/__tests__/mapBounds.test.ts && npx tsc --noEmit -p src/vscripts/tsconfig.json && npx tstl --project src/vscripts/tsconfig.json && python3 -m pytest mapgen -q` → all green.
- [ ] **Step 5: Commit** `feat(map): rectangular rim mesh + close tree corners — box wall not circle (Phase 1 Task 5.5)`.

**Phase 1 verification (VM, gated):** `bash scripts/vm.sh buildmap` (compile) + a `scripts/vm.sh qgate` Phase C re-run to confirm leash/camera/spawn still pass at the box boundary, then a Mac in-client visual pass (boxy clearing, tree wall, no void, no diagonal high-ground perch).

---

## Phase 2 — Ruins as line-of-sight cover

### Task 6: Ruin blocker data in arenaManifest + arena.json

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts` (add `ruins: readonly {x,y,radius}[]` OR derive from arena.json at runtime)
- Modify: `mapgen/arena.json`
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts`

**Interfaces:**
- Produces: `ARENA.ruins: readonly { x: number; y: number; radius: number }[]` — blocking circles, same coordinates the visual props use (single source, Task 8 emits them).

- [ ] **Step 1: Failing test** — assert `ARENA.ruins` is non-empty, every ruin is inside the box and outside the spawn ring + shop zone.
- [ ] **Step 2: Run → FAIL.**
- [ ] **Step 3:** Add a small hand-placed `ruins` array (4–6 ruins in the field, away from spawns/shop/ramps), OR mark it generated-from-`ruins.py` (Task 7) and read from arena.json. Prefer generated for single-source.
- [ ] **Step 4:** `bunx vitest run src/vscripts/lib` → PASS.
- [ ] **Step 5:** Commit `feat(map): ruin blocker circles in manifest+arena.json (Phase 2 Task 6)`.

### Task 7: mapgen/ruins.py — deterministic ruin placement

**Files:**
- Create: `mapgen/ruins.py`
- Create: `mapgen/test_ruins.py`

**Interfaces:**
- Consumes: `arena.json` (`play`, `spawnRadius`, shop points, ramp lanes for keep-outs).
- Produces: `place_ruins(arena, seed=4242) -> list[{"x","y","radius","model"}]` — deterministic spatial-hash placement (copy `trees.py`'s `_hash` + keep-out pattern), stock prop model names, radii for the blocker circle.

- [ ] **Step 1: Failing test** — `place_ruins` deterministic (same in → same out), all inside box, none within `spawnClearance` of a spawn or inside the shop zone, count in expected range.
- [ ] **Step 2: Run → FAIL** (`mapgen/ruins.py` absent).
- [ ] **Step 3:** Implement `place_ruins` mirroring `trees.py` structure exactly (pure geometry, fixed seed, `_hash` finalizer, keep-outs from arena.json).
- [ ] **Step 4:** `python3 -m pytest mapgen/test_ruins.py -q` → PASS.
- [ ] **Step 5:** Wire `place_ruins` into `genmap.py` so ruins are emitted into the map (visual props) AND their blocker circles written to `arena.json` `ruins[]` (feeds Task 6). Commit `feat(map): mapgen/ruins.py deterministic ruin placement (Phase 2 Task 7)`.

### Task 8: Arrow-vs-ruin block in terrainLaunchAdjust

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts` (`arrowCliffImpact` sibling or extend `terrainLaunchAdjust`)
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts`

**Interfaces:**
- Consumes: `ARENA.ruins`, existing `terrainLaunchAdjust({origin,dir,range,speed})`.
- Produces: a new pure `ruinBlockImpact(origin: Vec2, dir: Vec2, range: number): number | null` (nearest segment-vs-circle intersection distance, else null), folded into `terrainLaunchAdjust` so `distance = min(range, cliff ?? range, ruin ?? range)`. All 4 arrow abilities (`archer_arrow`, `archer_spread_shot`, `archer_sniper_shot`, `archer_explosive_arrow`) already call `terrainLaunchAdjust` — no per-ability change.

- [ ] **Step 1: Write the failing test**

```ts
it("stops an arrow at the near edge of a ruin in its path", () => {
  const ruin = ARENA.ruins[0];
  const origin: Vec2 = [ruin.x - 1000, ruin.y];
  const dir: Vec2 = [1, 0];
  const d = ruinBlockImpact(origin, dir, 3000);
  expect(d).not.toBeNull();
  expect(d!).toBeCloseTo(1000 - ruin.radius, -1);
});
it("returns null when no ruin is on the path", () => {
  expect(ruinBlockImpact([0, 0], [0, 1], 100)).toBeNull(); // assuming clear lane
});
```

- [ ] **Step 2: Run → FAIL** (`ruinBlockImpact` undefined).
- [ ] **Step 3:** Implement segment-vs-circle (project ruin center onto the ray, check perpendicular distance ≤ radius, return entry distance clamped to `[0,range]`), take the nearest ruin. Fold into `terrainLaunchAdjust`'s `distance`.
- [ ] **Step 4:** `bunx vitest run src/vscripts/lib && npx tsc --noEmit -p src/vscripts/tsconfig.json && npx tstl --project src/vscripts/tsconfig.json` → PASS/exit 0.
- [ ] **Step 5:** Commit `feat(map): arrows blocked by ruin cover via terrainLaunchAdjust (Phase 2 Task 8)`.

### Task 9: Vision blocking + runtime ruin props

**Files:**
- Modify: `src/vscripts/GameMode.ts` (or a new `src/vscripts/systems/ruins.ts`) — spawn ruin props + vision blockers on game start
- Test: `src/vscripts/systems/__tests__/ruins.test.ts` (pure placement/lookup; engine calls guarded by `IsServer`)

**Interfaces:**
- Consumes: `ARENA.ruins`.
- Produces: on `StartGame`, for each ruin: create the stock prop (`CreateUnitByName`/`SpawnEntityFromTableSynchronous` for a prop, mirroring how trees/mounts props are instantiated if runtime-spawned — otherwise props come from the compiled map and only the vision blocker is runtime) and register a vision blocker (the same mechanism the codebase already uses — verify: `GridNav`/`ent_dota_tree` vision or an `AddFOWViewer`-style call; if none exists, use the tree-blocker path props already get).

- [ ] **Step 1:** Determine whether ruin visual props come from the compiled map (via `ruins.py` → genmap) or must be runtime-spawned. Prefer compiled-map props (consistent with trees); runtime only adds vision blockers if the engine doesn't derive FOW from the prop mesh.
- [ ] **Step 2: Failing test** — pure helper `ruinPropSpawns(): {model,x,y}[]` returns one entry per `ARENA.ruins`.
- [ ] **Step 3:** Implement; guard all engine calls with `IsServer()`.
- [ ] **Step 4:** `bunx vitest run && npx tsc --noEmit && npx tstl` → green.
- [ ] **Step 5:** Commit `feat(map): ruin vision blockers + runtime props (Phase 2 Task 9)`.

**Phase 2 verification (VM, gated):** buildmap compile + qgate demo run (watch an arrow visibly stop at a ruin) + Mac visual (ruins present, block sightlines).

---

## Phase 3 — Full War3-flat (GATED — requires Carlos's explicit go)

### Task 10: Remove moat/water/plateau/mounts

**DO NOT START without Carlos confirming he wants the interior flattened** — this reverses his jul07 moat + montanhas playtest asks and is the single largest blast radius in the codebase.

**Blast radius (enumerate before touching):**
- `arenaManifest.ts`: delete `moat`, `plateau`, `mounts`, `ramps`, `river`, `slow`, `projectile.waterSpeedPct`; `zoneAt`/`heightAt` collapse to flat `field` + box `rim`; `arrowCliffImpact`/`segmentCrossesWater`/`terrainLaunchAdjust` lose their cliff/water branches (ruin block from Task 8 stays).
- `modifiers/modifier_in_water.ts`, `modifier_terrain_tracker.ts`: water/zone modifiers become dead — remove or no-op.
- `bots/huntNav.ts`, `bots/perception.ts`: high-ground / water pathing heuristics lose their inputs — simplify.
- `systems/terrainZones.ts`: zone lookup collapses.
- `mapgen/terrain.py`, `mesh_heights.py`, `meshgen.py`, `gen_minimap.py`: height bands collapse to flat; minimap legend re-done.
- Full arena test-suite rewrite + qgate Phase C + Mac visual.

Leave this task as a documented stub. When greenlit, re-plan it as its own dedicated plan (it is a subsystem removal, not a task).

---

## Self-Review

- **Spec coverage:** Decision 1 (rectangular) → Tasks 1,2,4,5 + Phase 3 stub. Decision 2 (FFA ring, derive from manifest) → Task 3. Decision 3 (ruins as LoS cover) → Tasks 6–9. ✓
- **Type consistency:** `ARENA.play.{halfWidth,halfHeight}`, `MAX_PLAY_RADIUS` (scalar shim), `clampToArena` (unchanged sig), `ARENA.ruins[]`, `ruinBlockImpact`, `place_ruins`, `ruinPropSpawns` — used consistently across tasks. ✓
- **No placeholders:** every code step shows real code against verified symbols (`terrainLaunchAdjust`, `arrowCliffImpact`, `SetCameraBoundsForPlayers`, `place_trees._hash`, `spawnPositions.ringPosition`). ✓
- **Open risk:** the exact `arena.json` export mechanism (Task 4 Step 3) — the repo has a contract test but the generator script wasn't located; Task 4 hand-writes the `play` block to match if no generator exists. Confirm during execution.
