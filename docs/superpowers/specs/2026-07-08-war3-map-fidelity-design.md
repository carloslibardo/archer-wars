# War3 Archer Wars Map Fidelity — Design

**Date:** 2026-07-08
**Status:** Draft — pending Carlos review
**Timing:** v1.1, post-publish, non-blocking. Publish ships on the current arena once the [publish quality gate](2026-07-08-publish-quality-gate-design.md) goes green; this spec's work starts only after that.

## Goal

Replace the current concentric-ring arena with a new map whose visual look and layout replicate the classic Warcraft 3 "Archer Wars" map: a walled, enclosed forest clearing where two sides trade arrows across open ground, ringed by tree cover and ruins.

## Important finding — correct the starting assumption before scoping work

This spec was requested on the premise that the map is a hand-authored Hammer level, so building a new one would mean opening Source 2 Hammer on the Windows VM and would be "not TS/lua work, can't be done by code agents." **That premise is wrong for this repo as of E1 (2026-07-05).** Read `mapgen/NOTES.md` before planning implementation:

> "Full round-trip proven 2026-07-05: `datamodel.py` parse → mutate → write kv2 → `dmxconvert -oe binary` → `resourcecompiler` = 56 compiled / 0 failed → playable vpk. **No Hammer GUI anywhere in the loop.**"

The actual pipeline:

1. `mapgen/seed/seed.vmap.txt` — a **keyvalues2 text export** of the original Hammer-authored `content/maps/archer_wars.vmap`, committed once and never hand-edited again. This is the only artifact that ever touched the Hammer GUI.
2. `mapgen/genmap.py` (+ `terrain.py`, `trees.py`, `mesh_heights.py`, `meshemit.py`, `meshgen.py`) — pure Python that **parses the seed, mutates it, and writes a new keyvalues2 vmap**: paints the `CDmeDotaTileGrid` height/water grid from `mapgen/arena.json`, places the spawn ring (`info_player_start_dota`), places trees (`ent_dota_tree`), and tunes the fog/lighting entities (`env_fog_controller`, `env_global_light`, `env_tonemap_controller`) already present in the seed.
3. On the VM, `scripts/vm-buildmap.ps1` runs that Python step, then `dmxconvert` (kv2 → binary v4) into `content/maps/archer_wars.vmap`, then `resourcecompiler` → `game/dota_addons/archer_wars/maps/archer_wars.vpk`.
4. `mapgen/arena.json` is a **generated export** of `src/vscripts/lib/arenaManifest.ts` (via `bun run export:arena`) — geometry is defined once in TypeScript and consumed by both gameplay code and the Python terrain painter, by construction.

**Consequence for this spec:** a "full new layout from scratch" is achievable largely as a **code change** — new arena geometry in `arenaManifest.ts`/`arena.json`, a new (or extended) `terrain.py` painting strategy, denser/varied `trees.py` placement, and new prop-placement code for ruins/rocks modeled on `trees.py`'s pattern (`ent_dota_tree` → analogous `CMapEntity` prop placements). None of that requires opening Hammer. Hammer-on-the-VM is only back in scope if Carlos wants something the tile-grid + entity-placement pipeline can't express — e.g., a different terrain material/texture palette (see Constraint below), a materially different world-grid extent, or bespoke hand-sculpted mesh terrain instead of the tile-grid.

**Known pipeline constraint worth flagging:** `cellConfiguration`/`cellsTileSet`/`cellsOrientation`/`cellsHidden` (the per-tile ground **texture** assignment) are explicitly left untouched by the current painter ("leave untouched" per `mapgen/NOTES.md`) — only height/water are painted. A War3-forest look wants visibly mossy/grassy ground rather than the seed's default texture, so either (a) the seed's default tile texture is already close enough, (b) `terrain.py` gains texture-painting the same way it gained height-painting, or (c) ground read comes primarily from density of tree/rock dressing over a texture that doesn't itself change. This needs a decision before implementation, not during.

## Reference look

Classic Warcraft 3 "Archer Wars": a top-down, tightly bounded forest clearing. Dense tree-line walls the whole play area so players can't see or walk past the arena edge; scattered ruins/rocks break up the tree line and provide minor visual variety (not gameplay cover, in the original — cover is a design decision for this repo, see Open questions); ground reads as mossy/grassy forest floor; a soft atmospheric fog/haze sits at the tree line so the enclosure reads as a forest, not a void. Players stand at opposite ends of one open central clearing and fire arrows across it. The current repo already has an enclosed rim wall, a central open area, and a partial tree belt (`trees.py`'s field forest belt) — the fidelity gap is density/coverage, ruin dressing, ground material, and the overall clearing shape (concentric rings vs. War3's simpler single clearing).

## Approach

1. **New arena geometry** in `src/vscripts/lib/arenaManifest.ts` — a layout pass, not a re-skin. Carlos's call: replace or simplify the current plateau/moat/mounts concentric-ring design in favor of something closer to War3's single open clearing ringed by forest, OR keep the current gameplay bands and only change the outer dressing. This is the first open question below.
2. **Re-export**: `bun run export:arena` regenerates `mapgen/arena.json` from the manifest (CI's drift-guard enforces this stays in sync — do not hand-edit `arena.json`).
3. **Terrain painting**: extend `mapgen/terrain.py` (height/water bands) if the new layout needs new bands; extend `mapgen/mesh_heights.py` to match band-for-band (it must mirror `arenaManifest.ts#heightAt` exactly, same as today).
4. **Forest dressing**: extend `mapgen/trees.py` (or add a sibling module, e.g. `mapgen/ruins.py`, following its exact pattern — deterministic spatial-hash placement, no `random` module, keep-out radii computed from `arena.json`) for denser tree coverage at the rim and new ruin/rock prop placements. Use **stock Dota 2 static props** for ruins/rocks (existing `.vmdl` assets already in the game's precache, the same way `trees.py` uses `tree_oak_00`/`mango_tree`) — do not author or rip new 3D models (see Non-goals).
5. **Fog/lighting tuning**: adjust the `env_fog_controller`/`env_global_light`/`env_tonemap_controller` KV values `genmap.py` already writes (fog start/end/density/color) for a heavier, more forest-like atmosphere than the current "brightened for readability" tuning — balance against the 2026-07-05 note that the seed's *default* fog read as "dark/murky-teal" and had to be pulled back; don't regress that readability fix.
6. **Build + verify on the VM**: `scripts/vm-buildmap.ps1` (genmap → dmxconvert → resourcecompiler), same as every other geometry change today. No Hammer GUI required for any of the above.
7. **Fallback (only if needed):** if step 1 concludes the tile-grid/entity-placement model can't express the desired shape (e.g., truly organic clearing boundary, hand-sculpted mesh cliffs, a different base ground material), re-author `mapgen/seed/seed.vmap.txt` by opening Hammer on the VM once, exporting a new seed via `dmxconvert -oe keyvalues2`, and re-running the same pipeline against it. This is real VM/Hammer work and — unlike steps 1–6 — genuinely cannot be done by a code agent; call it out explicitly as a separate, gated task if it turns out to be necessary.

## What must be re-derived when geometry changes (critical coupling)

Every one of these currently encodes the *old* arena's radii/shape and must be updated in lockstep, because **the engine-side leash, not GridNav, is the actual boundary enforcement** — see the note at `src/vscripts/lib/arenaManifest.ts:54-56`: "the arena's blocking rim lives only in the generated mesh; the live surface is effectively open... GridNav is rasterized from mesh collision" but is treated as unreliable, so movement is clamped independently in code.

| File | What couples to geometry | Why |
|---|---|---|
| `src/vscripts/lib/arenaManifest.ts` (`ARENA` const, lines 7-52) | Every radius/height band: `rim`, `field`, `moat`, `plateau`, `mounts`, `ramps`, `hillocks`, `cameraBound`, `spawnRadius` | Single source of truth — everything downstream is derived from this |
| `src/vscripts/lib/arenaManifest.ts:56` (`MAX_PLAY_RADIUS = ARENA.rim.inner`) | Hard movement leash radius | Must equal the new wall's inner radius exactly, or players either camp outside visible geometry or get clamped inside it while standing on rendered ground |
| `src/vscripts/systems/mapBounds.ts:9-32` | Consumes `MAX_PLAY_RADIUS`/`clampToArena` only — no hardcoded numbers, but the 0.25s tick + `FindClearSpaceForUnit` snap-back behavior should be re-verified at the new boundary shape (it assumes a circle; a non-circular War3-style clearing would need `clampToArena` itself reshaped, not just re-radius'd) | GridNav is unreliable in this addon; this is the actual boundary enforcement players experience |
| `src/panorama/cameraClamp.ts:9` (`const BOUND = 4800`) | Hand-mirrored copy of `ARENA.cameraBound` — **not imported, must be updated by hand** and stays in sync only by convention/comment | Panorama can't import the vscripts-only manifest; drift here silently un-clamps the camera |
| `src/vscripts/GameMode.ts` (`SetCameraBoundsForPlayers` call site — grep confirms it references `cameraBound`) | Server-side camera bound call | Belt-and-suspenders with the Panorama clamp; same value must move together |
| `mapgen/arena.json` | Full JSON mirror of `ARENA`, regenerated via `bun run export:arena` | Python terrain/tree/spawn painters read this, never the TS directly |
| `mapgen/terrain.py`, `mapgen/mesh_heights.py` | Band constants read from `arena.json`; `mesh_heights.py`'s docstring (lines 8-20) spells out the exact slope-degree budget per band (~45° GridNav walk/block threshold) | Slopes must stay inside walk/block thresholds or GridNav (and the fallback leash) disagree with what's rendered |
| `mapgen/trees.py` (keep-out radii: `SHOP_CLEAR`, `MOUNT_CLEAR`, ramp corridor math) | Every keep-out is a function of `arena.json` radii | A new layout without matching keep-outs will spawn trees inside the shop, on ramps, or clipping mounts |
| `mapgen/genmap.py` spawn ring (`--radius 3000` hardcoded in `scripts/vm-buildmap.ps1:30`) | Spawn ring radius | **Already drifted from the manifest today** — `ARENA.spawnRadius` is declared as 3800 in `arenaManifest.ts` but the actual build command passes `--radius 3000`, not read from `arena.json`. This spec's re-derivation pass should close that gap (wire the CLI to read `spawnRadius` from `arena.json`) rather than carry the drift into the new map. |
| `mapgen/gen_minimap.py` | Hardcoded world-window constants (`SIZE=1024`, `SCALE=8.0`, `HALF=4096.0` matching `resource/overviews/archer_wars.txt`) + a hand-authored color/height legend (`FIELD`, `PLATEAU`, `RIM` bands) | Minimap render must be re-run and its band colors/legend re-checked against the new height profile, or the overview image will show the old arena's shape |
| Spawn point count/seating | `--spawns 10` in `scripts/vm-buildmap.ps1:30`, consumed by `genmap.py`'s `make_spawn` ring | Open question below (1v1 vs FFA on the new layout) |

## Verification

- The [publish quality gate](2026-07-08-publish-quality-gate-design.md) Phase C (bounded bot match — kills → score → win reached) must re-pass on the new map. Phases A/B (ability/item effect sweeps) are geometry-agnostic in principle but should also be re-run once, since bot navigation and arrow line-of-sight/cliff-blocking (`arrowCliffImpact`, `heightAt`) are geometry-dependent.
- Manual Mac visual sanity pass: does the compiled map, viewed in-client, actually read as "War3 Archer Wars" — enclosed forest, visible tree wall at the boundary, ruins/rocks present, mossy ground, atmospheric fog, no visible void past the tree line from any playable position.
- Re-run `mapgen/gen_minimap.py` and eyeball the overview PNG against the new layout.
- Existing unit-test suites (`mapgen/test_terrain.py`, `test_mesh_heights.py`, `test_trees.py`, `test_genmap.py`, `src/vscripts/lib/__tests__/arenaManifest.test.ts`) will need their boundary-pinned expectations updated — this is by design (the pins force a conscious update, per `mapgen/NOTES.md`'s documented balance-change workflow), not a regression signal.

## Non-goals

- No gameplay/balance change: hero abilities, damage, movement speed, item catalog untouched.
- No new custom 3D models. Trees, ruins, and rocks use **stock Dota 2 assets already in the game's precache** (mirroring how `trees.py` uses `tree_oak_00.vmdl`/`mango_tree.vmdl`, and how the R10 scout shipped with the existing hawk model rather than a bespoke owl model). Custom model authoring, if ever wanted, is out of scope for this spec and would be a separate effort.
- No change to the shop system, spawn-point *mechanics* (only count/position may change per the open question below).
- Not a re-skin: this is a genuine new layout, not new textures/props dropped onto the current concentric-ring shape (per Carlos's decision).

## Risks

- **Layout change breaks collision/leash/spawns/camera** — the biggest risk, since (as the coupling table shows) at least 8 separate files encode the old radii/shape by hand or by convention, several without any import-time enforcement (`cameraClamp.ts`'s hand-mirrored `BOUND` is the clearest example). Mitigated by: doing the re-derivation pass as one deliberate step (not incrementally), then requiring a full quality-gate Phase C re-run before calling this done.
- **Non-circular clearing shape breaks `clampToArena`** — the current leash math (`arenaManifest.ts:60-69`) assumes a circular boundary (`distFromCenter` + uniform scale-to-radius). If the new War3-style layout isn't circular, this function needs a real rewrite (nearest-point-on-polygon, not scale-to-circle), which is more than a constants update — flag this as a sizing risk once the new shape is chosen.
- **Ground texture gap** — per the pipeline constraint above, the current tooling never paints tile textures, only height/water. If the stock texture doesn't read as "mossy forest floor," this spec's scope grows to include texture-painting work that doesn't exist yet anywhere in `mapgen/`.
- **Asset licensing** — mitigated by using only stock Dota 2 props/materials (same posture as `trees.py` today); no War3 asset ripping, clean-room dressing only.
- **Scope creep into "genuinely needs Hammer"** — if the layout research (approach step 1) concludes the tile-grid model can't express the desired shape, this spec's timeline changes (VM/Hammer work is manual, not agent-drivable) — surface that early rather than discovering it mid-implementation.

## Decisions (resolved by Carlos 2026-07-09)

1. **Arena shape and size → RECTANGULAR CLEARING.** Replace the concentric
   plateau/moat/mounts rings with a single flat rectangular forest clearing,
   most faithful to War3's boxy layout. **Consequence (now IN scope):**
   `clampToArena` (`arenaManifest.ts:60-69`) must be rewritten from
   scale-to-circle to a rectangular (axis-aligned box) clamp —
   `clamp(x, -halfW, halfW)` / `clamp(y, -halfH, halfH)`, with the same
   FindClearSpaceForUnit snap-back — and the camera-bound apply site
   (`ARENA.cameraBound` → `SetCameraBoundsForPlayers`), `mapBounds.ts`, and
   every consumer in the coupling table re-derived to the box extents rather
   than a single radius. `MAX_PLAY_RADIUS` becomes a
   `{halfWidth, halfHeight}` pair (a `PLAY_HALF_EXTENTS`); a `MAX_PLAY_RADIUS`
   compatibility shim (= min half-extent) is kept only where a scalar is still
   needed (e.g. spawn-ring radius default) to bound the blast radius of the
   change. Chosen over a circular clearing (cheaper, kept circular math) for
   fidelity — the boxy shape is the recognizable War3 silhouette.

2. **Spawn seating → KEEP FFA 10-SPAWN RING.** Matches the live
   `GameMode FFA_TEAMS` mode (1v1 opposite-ends seating would cap the match at
   2 players and fight the mode). The spawn ring is re-fitted inside the new
   rectangular boundary (inscribed ring, radius = min half-extent minus a
   margin) and — fixing the current drift — the `--spawns 10 --radius 3000`
   CLI values in `scripts/vm-buildmap.ps1` are **derived from the manifest**
   (`arenaManifest.ts`) instead of hand-passed, so the map geometry and the
   engine-side spawn/leash math can never diverge again.

3. **Ruins/rocks → LINE-OF-SIGHT COVER (new mechanic).** Ruins/rocks are not
   pure dressing: they block arrows and vision like cliffs. **Consequence (now
   IN scope):** a new arrow-vs-cover collision, modeled on the existing
   `arrowCliffImpact` integration — each ruin prop registers a blocking
   volume (center + radius, emitted by `mapgen/ruins.py` into `arena.json`
   alongside its visual placement, so the code-side blockers and the visible
   props are generated from one source and stay in lockstep), and the arrow
   projectile pipeline checks segment-vs-circle intersection against those
   volumes, impacting (and destroying the arrow) at the cover edge. Vision:
   ruins get `ent_dota_tree`-style / `LinkLuaModifier` vision-blocker treatment
   or a GridNav/`FOW` blocker, whichever the arrowCliffImpact path already
   uses. This materially increases scope + retest surface (Phase C + a new
   arrow-blocked-by-ruin unit test) — accepted deliberately for gameplay depth
   matching the War3 feel.
