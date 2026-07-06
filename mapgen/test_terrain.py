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
