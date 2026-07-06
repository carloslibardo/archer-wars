import json, math, os, sys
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


def ramp_centerline_vertices(ramp, r_from, r_to):
    """Grid vertices nearest the ramp centerline, deduped, inner to outer."""
    ang = 2 * math.pi * ramp / ARENA["ramps"]["count"]
    seen, verts = set(), []
    r = r_from
    while r <= r_to:
        i = round((r * math.cos(ang) - ORIGIN[0]) / CELL)
        j = round((r * math.sin(ang) - ORIGIN[1]) / CELL)
        if (i, j) not in seen:
            seen.add((i, j))
            verts.append((i, j))
        r += CELL / 8  # fine radial steps so no snapped vertex is skipped
    return verts


def test_ramp_centerlines_climb_one_level_per_step():
    # (a) from below the plateau top to past the moat: adjacent painted
    # vertices along every ramp differ by at most 1 level (0->1->2 grade),
    # and the climb actually reaches plateau level at the inner end.
    h, _ = painted()
    for ramp in range(ARENA["ramps"]["count"]):
        verts = ramp_centerline_vertices(ramp, 1300, 2600)
        levels = [h[j * (GRID_W + 1) + i] for i, j in verts]
        for a, b in zip(levels, levels[1:]):
            assert abs(a - b) <= 1, f"ramp {ramp} jumps {a}->{b}: {levels}"
        assert levels[0] == 2 and levels[-1] == 0 and 1 in levels, levels


def test_ramp_moat_crossings_stay_dry():
    # (b) the dry bridge holds on every ramp, not just ramp 0
    _, w = painted()
    for ramp in range(ARENA["ramps"]["count"]):
        for i, j in ramp_centerline_vertices(ramp, ARENA["moat"]["inner"], ARENA["moat"]["outer"]):
            assert w[j * (GRID_W + 1) + i] is False, f"ramp {ramp} vertex ({i},{j}) is wet"


def test_nonramp_plateau_edge_stays_sharp_cliff():
    # (c) off-ramp (angle 180° is between ramps 2 and 3) the plateau edge
    # still drops 2 full levels between adjacent vertices — the design cliff.
    h, _ = painted()
    assert h[vidx(-1536, 0)] == 2  # r=1536: plateau edge (<= 1600)
    assert h[vidx(-1792, 0)] == 0  # next vertex out: field floor


def test_hillocks_exist_and_edges_stay_walkable():
    # (d) deterministic level-1 hillocks in the outer field ring; every
    # neighbor of a hillock vertex is within 1 level (walkable from all sides)
    h, _ = painted()
    vw = GRID_W + 1
    hillocks = []
    for j in range(GRID_H + 1):
        for i in range(vw):
            if h[j * vw + i] != 1:
                continue
            x, y = ORIGIN[0] + i * CELL, ORIGIN[1] + j * CELL
            if math.sqrt(x * x + y * y) > ARENA["moat"]["outer"]:  # not a ramp landing
                hillocks.append((i, j))
    assert len(hillocks) >= 2, "expected a sprinkle of field hillocks"
    for i, j in hillocks:
        for di, dj in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            ii, jj = i + di, j + dj
            if 0 <= ii <= GRID_W and 0 <= jj <= GRID_H:
                assert abs(h[jj * vw + ii] - 1) <= 1, f"hillock ({i},{j}) edge too steep"


def test_hillocks_deterministic():
    h1, _ = painted()
    h2, _ = painted()
    assert h1 == h2
