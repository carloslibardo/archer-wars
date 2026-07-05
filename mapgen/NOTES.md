# mapgen notes

## Status: BLOCKED-ON-E1 for the real seed

Task E1 (VM `dmxconvert` export of the template map) has not landed, so this
lane was developed in **fixture mode** per the plan: `seed/fixture.vmap.txt` is
a minimal hand-written keyvalues2 vmap that `datamodel.py` parses cleanly.
When `seed/seed.vmap.txt` lands, `test_genmap.py` automatically prefers it —
re-run the test and re-verify the element/attribute findings below against the
real export.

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

## Known round-trip drift (re-check against the real seed in E3)

Output is NOT byte-faithful to the seed; datamodel.py normalizes on re-emit:

1. **`qangle`**: real Hammer exports type entity angles as `"qangle"`, which
   this datamodel.py does not know — `read_value` returns `None` and the
   attribute is silently dropped. The fixture uses `"angle"` to round-trip.
   If the real seed uses `qangle`, patch `read_value`/`_dmxtypes_str` to alias
   `qangle` → `Angle` before trusting output.
2. **`uint64` → `int`**: parsed `uint64` values come back as plain Python
   `int` and re-emit as `"int"` (e.g. `referenceID`). Generated spawns use
   `datamodel.UInt64` so they emit `"uint64"`, but pre-existing rows drift.
3. **Float formatting**: `"0 0 256"` re-emits as `"0.0 0.0 256.0"`; `0x0`
   re-emits as `0`.
4. **Empty names**: `"name" "string" ""` re-emits as unquoted `"name" string`
   (value None); the parser accepts it back, but the empty string is lost.

`resourcecompiler` on the VM (Task E3) is the true schema gate; if it rejects
the generated map, diff generated text vs seed for the drift classes above.
