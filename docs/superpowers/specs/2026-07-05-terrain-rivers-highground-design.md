# Design Spec — Dynamic Terrain: Rivers, High Ground & Elevation-Aware Vision

**Date:** 2026-07-05
**Status:** Approved (brainstorming) — pending implementation plan
**Feature:** Replace the flat grass arena with a procedurally generated concentric
terrain (central high-ground plateau, river moat, mountain rim) plus the gameplay
systems that make elevation and water matter: river slow + current + projectile
drag, cliffs that block arrows and route movement, and elevation-driven vision.

---

## 1. Motivation & Context

Today the arena is a flat plane. `mapgen/genmap.py` only stamps a radial ring of
10 `info_player_start_dota` spawns at a fixed `z=128`; there is no elevation,
water, or biome, and no real compiled `.vmap` is even committed (mapgen is
`BLOCKED-ON-E1` — the real Hammer seed export never landed). The stock Dota
minimap and native fog-of-war are fully engine-handled (zero custom code), but
they carry no tactical weight on a flat map: there is no high ground to contest
and nothing to block sight.

This feature makes the terrain a first-class gameplay layer while keeping the
repo's **code-first, procedural, testable** philosophy (the existing
`mapgen/datamodel.py` transformer pipeline) and the **radial-symmetric FFA
fairness** of the 10-spawn ring.

### Non-goals (YAGNI)
- No custom minimap or fog code — the engine minimap + native fog already work
  and become meaningful once real elevation exists. We add **nothing** there.
- No manual Hammer sculpting as the primary path (procedural generation instead).
- No biomes/weather/day-night terrain variation. One arena, one theme.
- No moving/AI water creatures, no destructible terrain.

---

## 2. Arena Topology (concentric, radially symmetric)

```
   /^^^^^^^^^^^\      ^ mountain rim (impassable wall)
  ^  ~~~~~~~~~  ^     ~ river moat (shallow band = slow, deep band = impassable)
 ^  ~  [====]  ~  ^   [==] central plateau = HIGH GROUND (vision king-of-hill)
 ^  ~  [ HG ]  ~  ^        reached only via ramps
  ^  ~~~~~~~~~  ^     S spawns just inside the rim
   \vvvvvvvvvvv/           ramps = land bridges field -> over moat -> up plateau
  S   S   S   S   S ...(10 spawns, evenly spaced)
```

From center outward: **plateau** (high ground) → **cliff edge** → **river moat**
(deep inner, shallow outer) → **grass field** → **mountain rim wall** (with
spawns just inside it). **Ramps** breach the moat + cliff at N symmetric angles so
the plateau is reachable and contested.

---

## 3. Architecture — Single Source of Truth

### 3.1 The shared manifest (`src/vscripts/lib/arenaManifest.ts`)

Pure data + pure geometry functions, **no game API** → unit-testable on Mac.
Both the Python generator and the Lua runtime consume the *same* constants, so
geometry and gameplay cannot drift.

```ts
// Concentric arena. All radii in Dota units from center [0,0].
export const ARENA = {
  center: [0, 0],
  spawnRadius: 3000,                                   // existing genmap ring
  rim:     { inner: 3200, outer: 3600, z: 600, blocking: true }, // mountain wall
  field:   { z: 128 },                                            // grass band
  moat:    { inner: 1900, outer: 2500, bedZ: -80,                 // river ring, 600u wide
             shallowBand: 250 },  // outer 250u = shallow (slow, passable); inner 350u = deep (impassable)
  plateau: { radius: 1400, z: 320, cliffBand: 200 },   // high ground + its cliff edge
  ramps:   { count: 5, width: 400 },                   // land bridges field -> plateau
  river:   { flow: "cw", currentSpeed: 110 },          // tangential current, clockwise
  slow:    { shallowPct: 30 },                         // -30% MS in shallow water
  projectile: { waterSpeedPct: 60 },                   // arrows at 60% speed over water
} as const;
```

**All numbers are first-pass and tunable** — they are balance knobs, not
architecture. They trace to DESIGN-FRESH (no dossier source for terrain).

### 3.2 Pure helpers (same file, tested in `lib/__tests__/`)

- `zoneAt(pos) -> "plateau" | "cliff" | "field" | "shallow" | "deep" | "rim"`
  — radius-band classification; ramp arcs override to `"field"` (passable, dry).
- `heightAt(pos) -> z` — analytic elevation; the generator carves geometry to
  match this exactly.
- `currentVectorAt(pos) -> [vx, vy]` — tangent to the moat ring × `currentSpeed`
  (clockwise); zero outside water.
- `segmentCrossesWater(a, b) -> bool` — does a straight segment cross the moat
  band (for projectile drag at launch).
- `arrowCliffImpact(origin, dir, launchZ) -> hitPos | null` — where an arrow
  first crosses a cliff boundary *uphill* of its launch elevation (else null).
- `isOnRamp(pos) -> bool` — ramp-arc test used by `zoneAt`.

### 3.3 Two consumers

- **Python** (`mapgen/`): a tiny `bun` script exports `ARENA` → committed
  `mapgen/arena.json`. `genmap.py` reads it and carves geometry from
  `heightAt`/`zoneAt`.
- **Runtime** (`src/vscripts/`): imports `ARENA` + helpers directly for all
  zone/current/vision/arrow logic.

The manifest lands **first** (Phase 0); all tracks then code against it in
parallel.

---

## 4. Component: Procedural Terrain Generator (Track A, Python)

### 4.1 Feasibility spike (HARD GATE — runs before any terrain code)

Biggest unknown: can `datamodel.py` synthesize Source 2 terrain geometry that
`resourcecompiler` accepts and the tools client loads without crashing?

**Spike:** generate one raised disc + one water plane, `dmxconvert` → binary v4,
`resourcecompiler` on the VM, load in tools mode, confirm no error and the shape
renders. **No terrain generation code proceeds until the spike is green.**

**Fallback ladder** (documented; try in order if the spike fails):
1. Heightfield-mesh (`CMapMesh` grid of quads, per-vertex Z).
2. Coarse `CMapMesh` grid (fewer verts, blockier terrain).
3. Worst case: a minimal Hammer-authored base world the generator only stamps
   entities into (elevation authored once, by hand, on the VM).

### 4.2 Generation pass (assuming spike passes)

- **Heightmap → mesh.** Sample `heightAt(x,y)` over an NxN grid (start 128²),
  emit a `CMapMesh` with per-vertex Z. Concentric bands (plateau/moat/rim/field)
  emerge from the sampler; ramps carve passable slopes.
- **Water plane.** Flat river-material mesh over the moat band near `z≈0` (above
  `bedZ`, so it reads as water). Purely visual — the *slow* is runtime, keyed off
  the manifest, not the water entity.
- **Blocking.** Deep-water ring + rim wall must be impassable → carved steep/tall
  enough that the navmesh rejects them. **Verified by bot pathing on the VM.**
  Fallback: explicit blocker entities if navmesh from geometry is unreliable.
- **Spawn ring.** Unchanged radial stamp, but Z now sampled from `heightAt` just
  inside the rim (not hardcoded 128).
- **Pipeline unchanged:** keyvalues2 → binary v4 (`dmxconvert`) →
  `resourcecompiler` on the VM.

### 4.3 Tests (`mapgen/test_genmap.py`, Mac)
- Generated vertex Zs match `heightAt` at sampled points.
- Spawn count/positions correct; all spawns on passable ground.
- No NaN/degenerate verts.

---

## 5. Component: River Runtime (Track B, TS→Lua)

### 5.1 Per-hero terrain brain

Every hero receives `modifier_terrain_tracker` (hidden) at spawn. It thinks every
~0.2s: computes `zoneAt(hero.pos)` and adds/removes effect modifiers on
transitions. One brain owns all terrain state — no scattered enter/leave logic.
(Skeleton with empty hook slots lands in Phase 0 so Tracks B and C extend it
without colliding.)

### 5.2 `modifier_in_water` (added when zone ∈ {shallow, deep})
- **Slow:** `MODIFIER_PROPERTY_MOVESPEED_BONUS_PERCENTAGE = -shallowPct` (-30%).
  Deep water is mostly impassable (navmesh); the slow is a backstop for units
  that arrive via blink/knockback.
- **Current:** `OnIntervalThink` nudges `SetOrigin += currentVectorAt(pos) * dt`,
  tangent to the moat (clockwise, 110 u/s). Gentle so it does not fight pathing;
  **server-side only** to avoid prediction desync.

### 5.3 Projectiles over water
- At **launch** (shared arrow path), `segmentCrossesWater(origin, origin+dir*range)`
  → if true, projectile speed × `waterSpeedPct` (60%). Linear projectiles cannot
  change speed mid-flight, so the decision is made once at cast. Bots'
  `trackArrowLaunch` receives the adjusted speed → threat model stays honest.

### 5.4 New files
- `systems/terrainZones.ts` — registers the tracker on hero spawn.
- `modifiers/modifier_terrain_tracker.ts`
- `modifiers/modifier_in_water.ts`

All effect *math* lives in `arenaManifest.ts`; modifiers only call it.

### 5.5 Tests
- Pure: `zoneAt`, `currentVectorAt`, `segmentCrossesWater` (Mac vitest).
- Modifier apply/remove + current push: VM smoke.

---

## 6. Component: High Ground & Cliffs (Track C, TS→Lua)

### 6.1 Vision advantage
- **Primary = engine-native.** Once Track A carves real plateau elevation (+320),
  Source 2 fog blocks uphill sight automatically. **Zero code.** This is where the
  stock minimap/fog finally carry weight.
- **Backstop** (works before/without real elevation): the tracker adds
  `modifier_high_ground` on the plateau granting a small bonus vision radius, so
  the king-of-hill reads even on the flat placeholder map.

### 6.2 Cliffs block arrows
- Per-projectile: `arrowCliffImpact(origin, dir, launchZ)` — if an arrow crosses a
  cliff boundary *uphill* of its launch elevation (field→plateau or field→rim), it
  impacts at the cliff edge instead of passing through. Same-elevation shots
  (plateau→plateau, field→field) unaffected.
- **Consistent with the existing invariant that ults bypass `arrowHitPipeline`:**
  ults also fly over cliffs; normal arrows respect them. Intentional, documented.

### 6.3 Cover / routing
- Pure geometry (Track A navmesh) — no runtime. The rim wall and plateau cliffs
  shape lanes; the **ramps** are the only plateau approaches, creating contested
  chokepoints. The moat's shallow band is crossable-but-slow everywhere else; the
  deep inner band blocks.

### 6.4 New files
- `modifiers/modifier_high_ground.ts`
- `arrowCliffImpact` + ramp helpers in `arenaManifest.ts`.
- Arrow-cliff wired into the shared arrow launch/think path.

### 6.5 Tests
- Pure: `arrowCliffImpact`, `isOnRamp` (Mac vitest).
- Fog-on-plateau + arrow-vs-cliff behavior: VM smoke + manual.

---

## 7. Build Plan (parallel)

### Phase 0 — Contract (barrier; must land first)
- `arenaManifest.ts` + `arena.json` export + all pure-fn tests.
- `modifier_terrain_tracker.ts` skeleton (empty hook slots).
- Terrain feasibility spike (concurrent — proves the vmap-geometry pipeline).
- **Nothing forks until manifest + spike are green.**

### Phase 1 — Three parallel tracks (each in its own git worktree)

| Track | Owns | Depends on |
|-------|------|-----------|
| **A · Terrain** | `genmap.py` heightmap→mesh, water, ramps, blocking; `test_genmap.py` | `arena.json`, spike |
| **B · River** | `modifier_in_water` (slow + current), water-projectile drag | manifest, tracker skeleton |
| **C · High-ground** | `modifier_high_ground`, `arrowCliffImpact`, vision backstop | manifest, tracker skeleton |

**Shared-file conflict mitigation:** B and C both touch the arrow launch path.
One integrator owns that hook and exposes two slots (water-speed, cliff-impact);
B/C deliver pure functions, the integrator wires them. The tracker skeleton in
Phase 0 means B/C only *add* modifier toggles — no shared-file churn.

### Phase 2 — Integration (barrier)
- Compile on VM; extend `vm-smoke.ps1`: bots path the moat/ramps, no
  stuck-in-water, `[E2E]` win marker still fires.
- Tune numbers; verify fog on the plateau and arrow-vs-cliff feel.

---

## 8. Testing Strategy (maps to the repo's three tiers)

1. **Unit (Mac, fast):** all pure helpers (`zoneAt`, `heightAt`,
   `currentVectorAt`, `segmentCrossesWater`, `arrowCliffImpact`, `isOnRamp`) +
   `test_genmap.py` geometry assertions.
2. **Headless e2e (VM):** compile resources, bots FFA, assert no script errors,
   bots navigate ramps/moat without getting stuck, `[E2E]` win marker fires.
3. **Manual:** `bun run launch` — feel of slow/current, cliff blocks, high-ground
   vision.

---

## 9. Risks & Mitigations

1. **Spike may fail** (Source 2 geometry synthesis too complex) → fallback ladder
   (§4.1): mesh → coarse grid → Hammer-authored base.
2. **Deep-water impassability via navmesh unproven** → explicit blocker entities
   as fallback.
3. **Current push vs pathing / prediction desync** → keep gentle, server-side
   `SetOrigin` only, cap displacement per tick.
4. **E1 blocker:** the real seed `.vmap` is still not committed. Track A must
   either obtain the base world (VM `dmxconvert` export) or generate the world
   mesh from scratch. This is an explicit Track A prerequisite.
5. **Arrow-cliff false positives** blocking legitimate shots → tune cliff bands,
   cover with `arrowCliffImpact` unit tests, validate manually.

---

## 10. Architecture Invariants Touched
- **Skillshot-only / `arrowHitPipeline`:** ults keep bypassing it → ults also
  ignore cliffs (§6.2). Normal arrows gain water-drag (§5.3) and cliff-impact.
- **Base-hero override / `heroForPlayer`:** unaffected; the tracker attaches to
  hero entities regardless of how they were assigned.
- **Bot convars / threat model:** water-adjusted projectile speed flows through
  `trackArrowLaunch` so bot threat perception stays correct.
- **Compiled artifacts gitignored:** generated `.vmap`/Lua stay build outputs;
  `mapgen/arena.json` (source-of-truth export) IS committed.
