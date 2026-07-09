# War3 Map Fidelity — Phase 3: Flatten Interior (Implementation Plan)

> Greenlit by Carlos 2026-07-09 ("2+3+4, then 1" — flatten, denser trees, more ruins, then VM). Supersedes the GATED stub Task 10 in `2026-07-09-war3-map-fidelity-plan.md`.

**Goal:** Collapse the arena interior to a **flat rectangular War3 clearing** — remove the moat/river, central plateau, field mounts, and ramps. Keep the Phase 1 box boundary + rectangular rim wall, the 10-spawn FFA ring, the Phase 2 ruins, and a denser tree wall. Result: flat green box, tree-walled perimeter, ruins as the only cover, spawns in a ring.

**Architecture:** `arenaManifest.ts` stays the single source of truth. `heightAt`/`zoneAt` collapse to two outcomes: inside the play box → flat `field.z` / `"field"`; outside → the box rim wall / `"rim"`. Everything that existed only to serve water/high-ground (3 modifiers, the terrain-zone system, bot terrain heuristics) is removed, not left inert. The python mesh pipeline emits a flat grid + box rim (no water plane, no plateau, no mounts, no ramps).

**Tech stack / constraints:** identical to the Phase 1/2 plan — Mac-allowed ops only (`bunx vitest run`, `npx tsc --noEmit`, `npx tstl`, `python3 -m pytest mapgen`, `bun run scripts/export-arena.ts`); `arenaManifest.ts` pure; TSTL rules (`Math.floor`, no handle sentinels); determinism in mapgen (seeded, no `random`/wall-clock); in-engine compile + visual are VM-only.

## Global end-state of the `ARENA` const

- **KEEP:** `center`, `spawnRadius`, `rim {inner,outer,z,blocking}`, `field {z}`, `play {halfWidth,halfHeight}`, `cameraBound`, `ruins[]`. (`rim` is now the BOX rim wall from Phase 1 Task 5.5, keyed off `play` via `boxEdgeInset`.)
- **REMOVE:** `moat`, `plateau`, `mounts`, `ramps`, `river`, `slow`, `projectile` (its only field was `waterSpeedPct`), and `hillocks` **iff** nothing outside the removed set consumes it (verify; hillocks fed moat/ramp-clearance scatter — likely removable).
- `Zone` type collapses to `"field" | "rim"`.

---

## Task P3-1: TS flatten (arenaManifest + terrain teardown + consumer fixups)

**Files:**
- Modify: `src/vscripts/lib/arenaManifest.ts`
- Delete: `src/vscripts/modifiers/modifier_in_water.ts`, `src/vscripts/modifiers/modifier_high_ground.ts`, `src/vscripts/modifiers/modifier_terrain_tracker.ts`, `src/vscripts/systems/terrainZones.ts`
- Modify (unwire + simplify): `src/vscripts/GameMode.ts`, `src/vscripts/bots/huntNav.ts`, `src/vscripts/bots/perception.ts`, `src/vscripts/bots/botAgent.ts`, `src/vscripts/systems/shopZone.ts`, `src/vscripts/systems/e2eBots.ts`
- Modify (tests): `src/vscripts/lib/__tests__/arenaManifest.test.ts`, `src/vscripts/bots/__tests__/huntNav.test.ts`, `src/vscripts/bots/__tests__/perceptionShop.test.ts`, plus delete any test that only covered the removed modifiers/system.
- Also: the modifier registration list / any `require`-all of modifiers must drop the 3 deleted modifiers.

**arenaManifest edits:**
- `heightAt(p)`: drop the plateau/ramp/moat/mount branches. Body becomes: `mh?` no longer exists → just: `const inset = boxEdgeInset(p); if (inset >= 0) return field.z; if (inset > -(rim.outer - rim.inner)) return lerp(field.z, rim.z, -inset/(rim.outer-rim.inner)); return rim.z;`
- `zoneAt(p)`: `return boxEdgeInset(p) >= 0 ? "field" : "rim";`
- Delete `currentVectorAt`, `segmentCrossesWater`, `isOnRamp`, `mountHeightAt`, `mountCenters`, and the `plateau/moat/mounts/ramps/river/slow/projectile` ARENA fields. `arrowCliffImpact` keeps only the `"rim"` case (drop `"cliff"`). `terrainLaunchAdjust` keeps the rim clamp + `ruinBlockImpact`; drop the water-speed branch (speed passes through unchanged).
- `Zone = "field" | "rim"`.

**Consumer fixups (search-and-fix, keep it compiling):**
- `GameMode.ts`: remove `new TerrainZones()` wiring + any import.
- `bots/*`: strip high-ground/water/plateau/moat heuristics from nav + perception; a flat map has no elevation to prefer/avoid. Keep ruin/lane/target logic. Simplify tests accordingly.
- `shopZone.ts` / `e2eBots.ts`: replace any `zoneAt`/height dependence with the flat reality (shop points are fixed coords; no zone gating).
- `modifier_terrain_tracker` removal means nothing attaches the water/high-ground modifiers — confirmed dead.

**TDD:** write/adjust tests FIRST — key assertions: `zoneAt([0,0]) === "field"` (center is now flat, NOT "plateau"); `heightAt([0,0]) === field.z`; `zoneAt([4000,4000]) === "field"`; a point just outside the box is `"rim"`; `heightAt` never returns plateau/moat heights anywhere. Delete tests asserting plateau/moat/mount/water behavior. Then implement. Gate: `bunx vitest run src/vscripts && npx tsc --noEmit -p src/vscripts/tsconfig.json && npx tstl --project src/vscripts/tsconfig.json` all green. Commit `feat(map): flatten interior — remove moat/plateau/mounts/ramps + terrain modifiers (Phase 3 TS)`.

## Task P3-2: Python mesh flatten + arena.json regen

**Files:** `mapgen/mesh_heights.py`, `mapgen/meshgen.py`, `mapgen/meshemit.py`, `mapgen/terrain.py`, `mapgen/gen_minimap.py`, `mapgen/genmap.py` + their tests; regen `mapgen/arena.json`.

- `mesh_heights.height_at`: mirror the TS collapse — inside box → `field.z`; box rim band → lerp; beyond → `rim_top`. Delete `mount_centers`/`mount_height_at`/`_on_ramp_angle` and the plateau/moat branches. Keep `box_edge_inset`.
- `meshgen`/`meshemit`/`genmap`: stop emitting the water plane, plateau, mounts, ramps; emit a flat grid at `field.z` inside the box + the box rim wall. Keep the spawn ring, tree dressing (`place_trees`), and ruin emission (`place_ruins`).
- `terrain.py`: level map collapses to field + box rim (drop plateau/moat/mount/water levels).
- `gen_minimap.py`: drop moat/plateau/mount rings; render a flat field + box rim rectangle. **Also fix the crop bug** found 2026-07-09: `HALF=4096` < box edge (4300) so the rim is off-canvas — raise the overview window so the whole box + rim is framed (keep the `w2px/w2py` mapping consistent with whatever Dota expects for the overview material; if the material mapping is fixed, at minimum ensure the box edge is within canvas).
- Regen: add/remove ARENA fields on the TS side (P3-1) → `bun run scripts/export-arena.ts` → arena.json reflects the flat manifest; update the contract test.

**TDD:** failing tests first (center height == field.z, no water/plateau levels anywhere, box rim present); implement; `python3 -m pytest mapgen -q` green; `bun run scripts/export-arena.ts && git diff --exit-code mapgen/arena.json` clean after commit. Commit `feat(map): flat mesh + minimap, drop water/plateau/mounts (Phase 3 python)`.

## Task P3-3: Denser tree wall + more ruins (on the flat map)

- `trees.py` `_box_perimeter_band` + `_corner_clusters`: tighten spacing / add rows so the perimeter reads as a SOLID forest wall (Carlos: "denser tree wall"). Keep deterministic + inside box. The interior field scatter can stay light (open clearing) or be thinned so the center is clear for combat.
- `arenaManifest.ts` `computeRuins` (or `ARENA.ruins`): increase ruin count for cover on the now-open flat field (Carlos: "more ruins"). With moat/mounts/ramps gone, keep-outs simplify to: inside box, outside spawn ring, off shop points, min-spacing between ruins. Target ~9–12 ruins spread through the field. Update `ruins.py`/tests + regen arena.json.
- TDD each; all 5 gates green; regen arena.json no-op after commit. Commit `feat(map): denser tree wall + more ruins on flat clearing (Phase 3 dressing)`.

## Phase 3 verification (VM, after P3-1..3 land + reviewed)
`scripts/vm-buildmap.ps1` compile (confirms ruin model paths resolve + flat map builds) + `scripts/vm.sh qgate` on the branch (leash/camera/spawn + all skills/items on the NEW flat map) + in-client visual. Regen a Mac preview (`preview_arena.py`) between P3-3 and VM for a quick look.

## Self-review
- Coverage: flatten (P3-1 TS + P3-2 py), denser trees + more ruins (P3-3), VM verify. ✓
- Consistency: `heightAt`==`height_at`, `Zone="field"|"rim"`, arena.json mirrors ARENA. ✓
- Risk: bot/perception simplification could over-remove target logic — adversarial review must confirm bots still hunt/shop/fight on the flat map, only the terrain heuristics are gone.
