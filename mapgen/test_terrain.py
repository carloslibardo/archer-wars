"""Tile-grid pins for terrain.paint_terrain (Phase 3 flatten, War3-fidelity
2026-07-09) — the court is level 0 everywhere inside the play box; only the
box rim wall band is raised. The legacy plateau cliff ring, moat/water,
ramps, and field mounts are gone outright — there is nothing left to paint
but the flat field, the rim, and the deterministic hillock sprinkle."""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from terrain import HILLOCK_LEVEL, RIM_LEVEL, paint_terrain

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


def test_center_is_flat_field():
    h, _ = painted()
    assert h[vidx(0, 0)] == 0


def test_former_plateau_and_moat_radii_stay_flat():
    # 1792 (old plateau cliff band) and 2560 (old moat ring) are now plain
    # flat field --- no wall level, no water, nothing but level 0.
    h, w = painted()
    for r in (1792, 2560):
        assert h[vidx(r, 0)] == 0, f"r={r} not flat"
        assert w[vidx(r, 0)] is False, f"r={r} is wet"


def test_spawn_ring_is_flat():
    h, _ = painted()
    r = ARENA["spawnRadius"]
    assert h[vidx(r, 0)] == 0


def test_rim_vertex_is_raised():
    h, _ = painted()
    # 4352 = 17 cells: inside rim band (rim.inner..rim.outer = 4300..4500)
    assert h[vidx(4352, 0)] == RIM_LEVEL


def test_outside_rim_stays_flat():
    h, w = painted()
    assert h[vidx(4096, 0)] == 0
    assert w[vidx(4096, 0)] is False


def test_no_water_anywhere():
    # the moat is gone --- the flat map has no water at all.
    _, w = painted()
    assert not any(w)


def test_no_plateau_wall_level_survives():
    # only 3 distinct levels exist now: 0 (field), 1 (hillock), RIM_LEVEL
    # (3, rim). The old plateau cliff-ring level (2) is gone outright.
    h, _ = painted()
    assert 2 not in h
    assert set(h) <= {0, HILLOCK_LEVEL, RIM_LEVEL}


def test_counts_returned():
    h, w = fresh()
    counts = paint_terrain(h, w, ARENA, ORIGIN, CELL, GRID_W, GRID_H)
    assert counts["rim"] == sum(1 for v in h if v == RIM_LEVEL)
    assert counts["water"] == 0
    assert counts["rim"] > 0
    assert counts["hillocks"] >= 2


def test_hillocks_only_in_outer_field_ring_clear_of_spawn():
    # deterministic level-1 hillocks are confined to the outer field ring
    # (band_in=3256 .. spawnRadius-spawnClearance) -- NOT the open center
    # court, and never crowding a spawn point.
    h, _ = painted()
    vw = GRID_W + 1
    band_in = 3256.0
    band_out = ARENA["spawnRadius"] - ARENA["hillocks"]["spawnClearance"]
    found = 0
    for j in range(GRID_H + 1):
        for i in range(vw):
            if h[j * vw + i] != HILLOCK_LEVEL:
                continue
            found += 1
            x, y = ORIGIN[0] + i * CELL, ORIGIN[1] + j * CELL
            r = math.hypot(x, y)
            assert band_in < r < band_out, f"hillock at r={r:.0f} outside the outer ring"
    assert found >= 2, "expected a sprinkle of field hillocks"


def test_center_court_stays_clear_of_hillocks():
    # the open center court (r well inside band_in) must never get a mound --
    # combat space stays clear.
    h, _ = painted()
    vw = GRID_W + 1
    for j in range(GRID_H + 1):
        for i in range(vw):
            x, y = ORIGIN[0] + i * CELL, ORIGIN[1] + j * CELL
            if math.hypot(x, y) < 2000:
                assert h[j * vw + i] == 0, f"hillock too close to center at ({x:.0f},{y:.0f})"


def test_hillocks_deterministic():
    h1, _ = painted()
    h2, _ = painted()
    assert h1 == h2
