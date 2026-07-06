# Terrain Geometry (Track A) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make the arena visually real — raised plateau, water moat with dry ramps, raised rim — by procedurally painting the Dota tile grid in the map source, compiled on the Windows VM with zero Hammer GUI.

**Architecture:** `mapgen/terrain.py` (pure, unit-testable) computes `verticesHeight` / `verticesWater` arrays from `mapgen/arena.json` (exported from `src/vscripts/lib/arenaManifest.ts` — the same single source of truth the gameplay layer uses, so visuals and invisible effects align by construction). `mapgen/genmap.py` applies the painter to the real seed (`mapgen/seed/seed.vmap.txt`, kv2 text) via the vendored `datamodel.py`. A VM pipeline script converts kv2 → binary (`dmxconvert`) and compiles (`resourcecompiler`) into the addon's playable map.

**Tech Stack:** Python 3 stdlib + vendored datamodel.py (Mac side); dmxconvert.exe + resourcecompiler.exe + scheduled-task Dota launch (VM side).

**Spike evidence (all proven 2026-07-05, commits 97ccd24..ce63e7d):**
- Real seed exported and committed; datamodel parses/writes it after qangle/null fixes.
- Terrain = `CDmeDotaTileGrid.tileGridData`: `verticesHeight` int[65×65], `verticesWater` bool[65×65], 64×64 cells of 256u spanning −8192..8192, seed all-flat.
- Full loop: paint → kv2 → dmxconvert → resourcecompiler = 56 compiled/0 failed → map loads, physics created, bots reach GAME_IN_PROGRESS, zero script errors.

## Global Constraints

- `mapgen/arena.json` is the geometry source of truth. Radii used below: plateau.radius=1400, plateau.cliffBand=200, moat.inner=1900, moat.outer=2500, rim.inner=3200, rim.outer=3600, ramps.count=5, ramps.width=400, spawnRadius=3000. NEVER hardcode these in painter logic — always read from the JSON.
- Height levels (tile-grid ints): field=0, plateau=2, rim=3. Cliff band = the natural tile-system step between adjacent vertex levels; no smoothing pass (Dota renders discrete cliff steps — that IS the art style).
- Ramps must be DRY and LEVEL-0 across the moat band: a water vertex on a ramp arc is a bug (mirrors `isOnRamp` in `arenaManifest.ts`: `r < moat.inner || r > moat.outer → false`, else within `ramps.width/2` of a ramp-center angle → true; ramp i centered at `i * 2π/count`).
- `datamodel.py` stays vendored; only the already-committed qangle/None patches distinguish it from upstream. New behavior belongs in new modules, not in datamodel.py.
- Python is stdlib-only (json, math, sys, os, argparse, uuid). Tests via `python3 -m pytest mapgen/ -q` on Mac — no Dota, no VM.
- Only `verticesHeight` and `verticesWater` change in the tile grid. `cellConfiguration`, `cellsTileSet`, `cellsOrientation`, `objects*` arrays stay untouched (uniform in seed; semantics unverified).
- VM paths: repo at `C:\aw\archer-wars` (junction-linked into Dota); tools at `C:\steamcmd\steamapps\common\dota 2 beta\game\bin\win64`; interactive runs ONLY via scheduled tasks (`aw_spike` pattern), never bare SSH.
- Compiled artifacts (vmap binaries, vpk) are never committed; kv2 text outputs under `mapgen/` are gitignored except the seed.

---

### Task 1: Terrain painter module (pure logic)

**Files:**
- Create: `mapgen/terrain.py`
- Test: `mapgen/test_terrain.py`

**Interfaces:**
- Produces: `paint_terrain(heights, water, arena, origin, cell_size, grid_w, grid_h) -> dict` — mutates the two sequences in place (list-like protocol: index get/set, len), returns counts `{"plateau": int, "rim": int, "water": int}`. `arena` is the parsed arena.json dict. `origin` is `(x, y)` of vertex (0,0). Vertex (i, j) world pos = `(origin[0] + i*cell_size, origin[1] + j*cell_size)`; index = `j * (grid_w + 1) + i`.
- Produces: `is_on_ramp(x, y, arena) -> bool` (module-level, reused by tests).

- [ ] **Step 1: Write the failing tests**

```python
# mapgen/test_terrain.py
import json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from terrain import paint_terrain, is_on_ramp

ARENA = json.load(open(os.path.join(os.path.dirname(__file__), "arena.json")))
GRID_W = GRID_H = 64
CELL = 256.0
ORIGIN = (-8192.0, -8192.0)
NV = (GRID_W + 1) * (GRID_H + 1)

def fresh():
    return [0] * NV, [False] * NV

def vidx(x, y):
    i = round((x - ORIGIN[0]) / CELL)
    j = round((y - ORIGIN[1]) / CELL)
    return j * (GRID_W + 1) + i

def painted():
    h, w = fresh()
    paint_terrain(h, w, ARENA, ORIGIN, CELL, GRID_W, GRID_H)
    return h, w

def test_center_is_plateau_level():
    h, _ = painted()
    assert h[vidx(0, 0)] == 2

def test_field_ring_stays_flat_and_dry():
    h, w = painted()
    # 1792 = 7 cells from center: inside field ring (1600 < r < 1900), exact vertex
    assert h[vidx(1792, 0)] == 0
    assert w[vidx(1792, 0)] is False

def test_moat_vertex_off_ramp_is_water():
    # (-2048, 0) → r=2048 in moat band; angle π is between ramp 2 (144°) and ramp 3 (216°)
    h, w = painted()
    assert w[vidx(-2048, 0)] is True
    assert h[vidx(-2048, 0)] == 0

def test_ramp_vertex_in_moat_band_is_dry():
    # (2048, 0) → r=2048, angle 0 = ramp 0 center
    assert is_on_ramp(2048, 0, ARENA) is True
    _, w = painted()
    assert w[vidx(2048, 0)] is False

def test_rim_vertex_is_raised():
    h, _ = painted()
    # 3328 = 13 cells: inside rim band (3200..3600)
    assert h[vidx(3328, 0)] == 3

def test_outside_rim_stays_flat():
    h, w = painted()
    assert h[vidx(4096, 0)] == 0
    assert w[vidx(4096, 0)] is False

def test_counts_returned():
    h, w = fresh()
    counts = paint_terrain(h, w, ARENA, ORIGIN, CELL, GRID_W, GRID_H)
    assert counts["plateau"] == sum(1 for v in h if v == 2)
    assert counts["rim"] == sum(1 for v in h if v == 3)
    assert counts["water"] == sum(1 for v in w if v)
    assert counts["water"] > 0 and counts["plateau"] > 0 and counts["rim"] > 0
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `python3 -m pytest mapgen/test_terrain.py -q`
Expected: FAIL with `ModuleNotFoundError: No module named 'terrain'`

- [ ] **Step 3: Implement the painter**

```python
# mapgen/terrain.py
"""Paint the concentric arena into a Dota tile grid.

Pure logic over plain sequences — no datamodel import, so it unit-tests on
any machine. Geometry comes exclusively from arena.json (the export of
src/vscripts/lib/arenaManifest.ts), keeping visuals aligned with the
invisible gameplay layer by construction.
"""
import math

PLATEAU_LEVEL = 2
RIM_LEVEL = 3


def is_on_ramp(x, y, arena):
    """Mirror of arenaManifest.ts isOnRamp: dry arcs bridging the moat band."""
    r = math.sqrt(x * x + y * y)
    if r < arena["moat"]["inner"] or r > arena["moat"]["outer"]:
        return False
    ang = math.atan2(y, x) % (2 * math.pi)
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    half = (arena["ramps"]["width"] / 2) / r  # half-width in radians at r
    for i in range(n):
        d = abs((ang - i * seg + math.pi) % (2 * math.pi) - math.pi)
        if d <= half:
            return True
    return False


def paint_terrain(heights, water, arena, origin, cell_size, grid_w, grid_h):
    """Set per-vertex height levels and water flags for the concentric arena.

    heights/water are mutated in place (len == (grid_w+1)*(grid_h+1)).
    Returns {"plateau": n, "rim": n, "water": n} for logging/assertions.
    """
    plateau_r = arena["plateau"]["radius"] + arena["plateau"]["cliffBand"]
    counts = {"plateau": 0, "rim": 0, "water": 0}
    vw = grid_w + 1
    for j in range(grid_h + 1):
        for i in range(vw):
            x = origin[0] + i * cell_size
            y = origin[1] + j * cell_size
            r = math.sqrt(x * x + y * y)
            idx = j * vw + i
            if r <= plateau_r:
                heights[idx] = PLATEAU_LEVEL
                counts["plateau"] += 1
            elif arena["rim"]["inner"] <= r <= arena["rim"]["outer"]:
                heights[idx] = RIM_LEVEL
                counts["rim"] += 1
            if (
                arena["moat"]["inner"] <= r <= arena["moat"]["outer"]
                and not is_on_ramp(x, y, arena)
            ):
                water[idx] = True
                counts["water"] += 1
    return counts
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `python3 -m pytest mapgen/test_terrain.py -q`
Expected: 7 passed

- [ ] **Step 5: Commit**

```bash
git add mapgen/terrain.py mapgen/test_terrain.py
git commit -m "feat(mapgen): terrain painter — arena heights + moat water from arena.json"
```

---

### Task 2: genmap --terrain integration

**Files:**
- Modify: `mapgen/genmap.py`
- Test: `mapgen/test_genmap.py` (extend)

**Interfaces:**
- Consumes: `terrain.paint_terrain`, `datamodel.load/write`, seed structure per `mapgen/NOTES.md` (tile grid node = `world.children[type=='CMapDotaTileGrid']`; data element = the child element attr holding `verticesHeight`, found by DFS as in `spike_terrain.py`).
- Produces: CLI `python3 genmap.py --seed S --out O [--spawns N --radius R] [--terrain --arena arena.json]`. Without `--terrain`, behavior is byte-identical to today (spawn ring only).

- [ ] **Step 1: Write the failing test**

Add to `mapgen/test_genmap.py`:

```python
def test_terrain_flag_paints_grid(tmp_path):
    seed = _seed_path()  # existing helper; prefers seed/seed.vmap.txt
    if "seed.vmap.txt" not in seed:
        import pytest
        pytest.skip("real seed required")
    out = tmp_path / "out.vmap.txt"
    subprocess.run(
        [sys.executable, GENMAP, "--seed", seed, "--out", str(out),
         "--spawns", "10", "--radius", "3000", "--terrain"],
        check=True, cwd=MAPGEN_DIR,
    )
    import datamodel
    dm = datamodel.load(str(out))
    g = _find_tile_data(dm)  # DFS helper mirroring spike_terrain.find_tile_grid
    heights = list(g.get("verticesHeight"))
    water = list(g.get("verticesWater"))
    assert max(heights) == 3 and heights.count(2) > 50
    assert sum(1 for b in water if b) > 50
```

(If `test_genmap.py` lacks `_seed_path`/`_find_tile_data` helpers, add them in this task; `_find_tile_data` is a copy of `find_tile_grid` from `spike_terrain.py`.)

- [ ] **Step 2: Run test to verify it fails**

Run: `python3 -m pytest mapgen/test_genmap.py -q`
Expected: FAIL (unknown argument `--terrain`)

- [ ] **Step 3: Implement**

In `genmap.py` `main()`: add `--terrain` (store_true) and `--arena` (default `arena.json` beside the script). When set, after spawn placement:

```python
    if args.terrain:
        import json as _json
        import terrain as _terrain
        arena = _json.load(open(args.arena))
        grid_node = next(
            c for c in world.get("children") if c.type == "CMapDotaTileGrid"
        )
        data = _find_tile_data(dm)   # DFS as in spike_terrain.py, module-level here
        gw, gh = data.get("gridWidth"), data.get("gridHeight")
        origin = grid_node["origin"]
        cell = 16384.0 / gw
        counts = _terrain.paint_terrain(
            data.get("verticesHeight"), data.get("verticesWater"),
            arena, (origin[0], origin[1]), cell, gw, gh,
        )
        print(f"terrain: plateau_v={counts['plateau']} rim_v={counts['rim']} water_v={counts['water']}")
```

Note: `data.get("verticesHeight")` returns datamodel `_IntArray` (list subclass) — `paint_terrain` mutates it in place; no reassignment needed.

- [ ] **Step 4: Run tests**

Run: `python3 -m pytest mapgen/ -q`
Expected: all pass (terrain + genmap suites)

- [ ] **Step 5: Delete spike, commit**

`spike_terrain.py` is superseded by `--terrain`; delete it.

```bash
git rm mapgen/spike_terrain.py
git add mapgen/genmap.py mapgen/test_genmap.py
git commit -m "feat(mapgen): genmap --terrain paints arena heights/water into the tile grid"
```

---

### Task 3: VM build pipeline script

**Files:**
- Create: `scripts/vm-buildmap.ps1`

**Interfaces:**
- Consumes: `mapgen/genmap.py --terrain` (Task 2), VM tool paths from Global Constraints.
- Produces: compiled `archer_wars.vpk` in the addon's `game/.../maps/`, replacing the flat map, plus `C:\aw-buildmap-result.txt` evidence file. The ORIGINAL flat binary vmap is backed up once to `content/maps/archer_wars_flat_backup.vmap` (skip if exists).

- [ ] **Step 1: Write the script**

```powershell
# scripts/vm-buildmap.ps1 — regenerate + compile the arena map from arena.json.
# Runs over SSH (no GUI needed — resourcecompiler works headless for maps).
param(
  [string]$Dota  = "C:\steamcmd\steamapps\common\dota 2 beta",
  [string]$Repo  = "C:\aw\archer-wars",
  [string]$MapName = "archer_wars"
)
$ErrorActionPreference = "Stop"
$win64   = Join-Path $Dota "game\bin\win64"
$result  = "C:\aw-buildmap-result.txt"
$mapsDir = Join-Path $Repo "content\maps"
$seedTxt = Join-Path $Repo "mapgen\seed\seed.vmap.txt"
$outTxt  = Join-Path $Repo "mapgen\out_terrain.vmap.txt"
"buildmap start $(Get-Date -Format o)" | Out-File $result -Encoding utf8

# one-time backup of the original flat map
$orig = Join-Path $mapsDir "$MapName.vmap"
$bak  = Join-Path $mapsDir ($MapName + "_flat_backup.vmap")
if ((Test-Path $orig) -and -not (Test-Path $bak)) {
  Copy-Item $orig $bak
  "backed up flat map to $bak" | Add-Content $result
}

# 1) paint terrain + spawn ring from arena.json
python (Join-Path $Repo "mapgen\genmap.py") --seed $seedTxt --out $outTxt `
  --spawns 10 --radius 3000 --terrain 2>&1 | Add-Content $result
if ($LASTEXITCODE -ne 0) { throw "genmap failed" }

# 2) kv2 text -> binary vmap (replaces the map source in content/)
& "$win64\dmxconvert.exe" -i $outTxt -o $orig -oe binary 2>&1 | Add-Content $result
if ($LASTEXITCODE -ne 0) { throw "dmxconvert failed" }

# 3) compile to vpk
$contentVmap = Join-Path $Dota "content\dota_addons\archer_wars\maps\$MapName.vmap"
& "$win64\resourcecompiler.exe" -i $contentVmap 2>&1 |
  Select-Object -Last 8 | Add-Content $result
if ($LASTEXITCODE -ne 0) { throw "resourcecompiler failed" }

$vpk = Join-Path $Dota "game\dota_addons\archer_wars\maps\$MapName.vpk"
"vpk: $((Get-Item $vpk).Length) bytes, $(Get-Item $vpk).LastWriteTime" | Add-Content $result
"buildmap done $(Get-Date -Format o)" | Add-Content $result
```

- [ ] **Step 2: Deploy and run on the VM (orchestrator step, via SSH)**

```bash
scp -i ~/.ssh/aw_vm_key -P 2222 scripts/vm-buildmap.ps1 builder@localhost:C:/aw/archer-wars/scripts/
ssh -i ~/.ssh/aw_vm_key -p 2222 builder@localhost 'powershell -ExecutionPolicy Bypass -File C:\aw\archer-wars\scripts\vm-buildmap.ps1'
ssh -i ~/.ssh/aw_vm_key -p 2222 builder@localhost 'powershell -Command "Get-Content C:\aw-buildmap-result.txt"'
```

Expected: `buildmap done`, resourcecompiler `0 failed`, vpk larger than the 3.0MB flat build. Check python availability first (`python --version`); if missing, use `py -3` fallback in the script.

- [ ] **Step 3: Commit**

```bash
git add scripts/vm-buildmap.ps1
git commit -m "feat(mapgen): VM pipeline — regenerate archer_wars map from arena.json and compile"
```

---

### Task 4: Visual + e2e gate on the generated map

**Files:**
- Modify: `scripts/vm-smoke.ps1` (no map-name change needed — map keeps the `archer_wars` name, so the existing smoke covers it; add terrain-visual screenshot pull note)

**Steps:**

- [ ] **Step 1: Run the full smoke on the VM** (scheduled task `aw_smoke`, orchestrator-driven): compile step inside vm-smoke re-compiles the new map; bots must play to `[E2E]` win on the TERRAIN map — proves ramps/pathing work (bots not stuck in moat).

- [ ] **Step 2: Screenshot verification**: pull `C:\aw-shots\*.png`, visually confirm: raised center plateau with cliff ring, water moat with 5 dry ramp bridges, raised rim. The orchestrator (has vision) does this check directly.

- [ ] **Step 3: Terrain assertions already in vm-smoke.ps1** (`TERRAIN FAIL` markers) must pass — no modifier script errors + E2E win marker present.

- [ ] **Step 4: If bots stall** (no win marker): most likely cause is ramp width vs pathfinding. Diagnose from console log; remedies in order: widen `ramps.width` in `arenaManifest.ts` (then `bun run export:arena`, re-run pipeline — CI drift-guard keeps JSON in sync), or drop plateau to level 1. Any ARENA change must re-run `bun run test` on Mac (boundary pins) and be committed with the re-exported arena.json.

- [ ] **Step 5: Commit** any smoke-script/docs tweaks.

---

### Task 5: Local map artifact sync + docs

**Files:**
- Modify: `mapgen/NOTES.md`, `docs/runbooks/local-mac-sync.md` (or create section), `CLAUDE.md` mapgen row if stale
- Decide: whether `content/maps/archer_wars.vmap` (binary, ~2-7MB) gets committed so Mac-local `bun run launch` sees the terrain map. Original repo has no committed map (VM-only artifact) — KEEP that convention: document that the map is generated (VM `vm-buildmap.ps1`), and Mac playtesting of terrain requires either pulling the compiled vpk or running the pipeline. Commit the decision to NOTES.md.

**Steps:**

- [ ] **Step 1:** Update `mapgen/NOTES.md`: pipeline section (genmap --terrain → vm-buildmap.ps1 → smoke), backup file location, regeneration-on-balance-change workflow (edit ARENA → export:arena → vm-buildmap → smoke).
- [ ] **Step 2:** Note in `docs/PUBLISHING.md`: workshop publish must run AFTER vm-buildmap so the published vpk carries terrain.
- [ ] **Step 3:** Commit docs.

---

### Task 6 (stretch, only after Tasks 1-5 verified): tile-set dressing

Decorations (`objects*` arrays) and tile-set texture variation (`cellsTileSet`) are DESIGN-FRESH and semantics-unverified. Do NOT attempt in this plan; file as follow-up spike. Recorded here so the gap is explicit, not forgotten.
