# mapgen notes

## Status: E1 LANDED — real seed committed, pipeline proven on VM

`seed/seed.vmap.txt` is the real `content/maps/archer_wars.vmap` exported on
the VM: `dmxconvert -i archer_wars.vmap -o seed.vmap.txt -oe keyvalues2`
(binary dmx 9 / vmap 20 → keyvalues2 4 / vmap 40). Full round-trip proven
2026-07-05: `datamodel.py` parse → mutate → write kv2 → `dmxconvert -oe
binary` → `resourcecompiler` = **56 compiled / 0 failed** → playable vpk.
No Hammer GUI anywhere in the loop.

## Terrain schema (the real find): CDmeDotaTileGrid

Dota terrain is NOT freeform mesh — it's a tile grid. Under
`world.children[CMapDotaTileGrid]` sits an element attr `tileGridData`
(`CDmeDotaTileGrid`) with plain arrays:

| attr | size | meaning |
|------|------|---------|
| `gridWidth`/`gridHeight` | 64×64 | cells of 256u; grid spans −8192..8192, origin attr on the node |
| `verticesHeight` | int[65×65=4225] | height LEVEL per vertex (seed: all 0 = flat) |
| `verticesWater` | bool[4225] | water per vertex (seed: all false) |
| `cellConfiguration` | int[3×4096] | uniform (2,5292,−1) in seed — leave untouched |
| `cellsTileSet`/`cellsOrientation`/`cellsHidden` | 4096 | uniform 0/0/false |
| `edgesPath` | bool[8320] | path edges |
| `objects*` (8 arrays) | 66049 (257²) | decoration grid: props/plants/trees/rotation |

Terrain generation = computing `verticesHeight` + `verticesWater` from
`arena.json` radii. `spike_terrain.py` does exactly this (plateau=2, rim=3,
moat water minus ramp arcs).

## Historical: fixture mode (pre-E1)

`seed/fixture.vmap.txt` is the minimal hand-written kv2 vmap this lane used
before the real seed landed. Kept for fast parser tests.

## Element structure (fixture; mirrors documented Source-2 vmap conventions)

```
CMapRootElement                      (dm.root)
├── isprefab: bool
├── editorbuild / editorversion: int
└── world: CMapWorld                 (root.get("world"))
    ├── nodeID: int
    ├── referenceID: uint64
    ├── children: element_array      ← spawns are appended here
    │   └── CMapEntity
    │       ├── nodeID: int          (unique per node; generated spawns use 10000+i)
    │       ├── referenceID: uint64
    │       ├── origin / scales: vector3
    │       ├── angles: angle        (see qangle note below)
    │       └── entity_properties: EditGameClassProps
    │           └── classname: string
    └── mapUsageType: string
```

`genmap.py` mirrors exactly this CMapEntity attribute set for the generated
`info_player_start_dota` ring.

## Vendored datamodel.py — verified API notes

- Source: Artfunkel/BlenderSourceTools `io_scene_valvesource/datamodel.py`
  (MIT, license header kept). Vendored byte-exact, BOM included.
- `datamodel.QAngle` does **not** exist; the kv2 `"angle"` type is
  `datamodel.Angle`. (Plan's sample code adapted accordingly.)
- kv2 parser requires `"id" "elementid" "<uuid>"` as the FIRST line inside
  every `{ }` block — attribute lines before `id` are silently dropped.
- Supported write encodings: `keyvalues2` versions 1–4 (we write 4).
- Appending an Element to a parsed `element_array` is safe: `echo()` recounts
  `_users` from the root graph at write time, so appended elements serialize
  inline.

## Round-trip drift — status after E1/E3 verification

Output is NOT byte-faithful to the seed, but every blocking drift is FIXED
(datamodel.py patched 2026-07-05; dmxconvert+resourcecompiler accept output):

1. **`qangle`** — FIXED: `QAngle(Angle)` registered as kv2 type `"qangle"`;
   entity/sun angles (e.g. env_global_light `66 330 0`) now round-trip.
   Fixture-era `"angle"` also still works.
2. **None values** — FIXED: `_make_attr_str` now emits `"name" "string" ""` /
   `"target" "element" ""`; the previous bare `"name" string` form made
   dmxconvert abort with "Expecting attribute type".
3. **`uint64` → `int`**: still drifts (referenceID re-emits as int) —
   dmxconvert accepts it; harmless.
4. **Float formatting**: `"0 0 256"` → `"0.0 0.0 256.0"` — harmless.
5. **`$prefix_element$` thumbnail**: dropped on re-emit (asset preview JPEG,
   ~4MB) — harmless, editor-only cosmetics.
