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

def test_center_court_is_flat():
    # The court is deliberately level 0: GridNav rejects level transitions,
    # so the center is enclosed by the wall ring instead of raised.
    h, _ = painted()
    assert h[vidx(0, 0)] == 0

def test_field_ring_stays_flat_and_dry():
    h, w = painted()
    # 1792 = 7 cells from center: inside field ring (1600 < r < 1900), exact vertex
    assert h[vidx(1792, 0)] == 0
    assert w[vidx(1792, 0)] is False

def test_moat_vertex_off_ramp_is_water():
    # (-2560, 0) → r=2560 in moat band (2400..3000); angle π is between ramp 2
    # (144°) and ramp 3 (216°), so off-ramp → wet
    h, w = painted()
    assert w[vidx(-2560, 0)] is True
    assert h[vidx(-2560, 0)] == 0

def test_ramp_vertex_in_moat_band_is_dry():
    # (2048, 0) → r=2048, angle 0 = ramp 0 center
    assert is_on_ramp(2048, 0, ARENA) is True
    _, w = painted()
    assert w[vidx(2048, 0)] is False

def test_rim_vertex_is_raised():
    h, _ = painted()
    # 4352 = 17 cells: inside rim band (rim.inner..rim.outer = 4300..4500)
    assert h[vidx(4352, 0)] == 3

def test_outside_rim_stays_flat():
    h, w = painted()
    assert h[vidx(4096, 0)] == 0
    assert w[vidx(4096, 0)] is False

def test_counts_returned():
    h, w = fresh()
    counts = paint_terrain(h, w, ARENA, ORIGIN, CELL, GRID_W, GRID_H)
    assert counts["wall"] == sum(1 for v in h if v == 2)
    assert counts["rim"] == sum(1 for v in h if v == 3)
    assert counts["water"] == sum(1 for v in w if v)
    assert counts["water"] > 0 and counts["wall"] > 0 and counts["rim"] > 0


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


def test_ramp_centerlines_are_flat_gates():
    # (a) every ramp centerline is a FLAT level-0 corridor from inside the
    # court, through the wall-ring gate, across the bridge to the outer bank
    # (GridNav walks single-level routes only).
    h, _ = painted()
    for ramp in range(ARENA["ramps"]["count"]):
        verts = ramp_centerline_vertices(ramp, 1300, 2600)
        levels = [h[j * (GRID_W + 1) + i] for i, j in verts]
        assert all(lv == 0 for lv in levels), f"ramp {ramp} not flat: {levels}"


def test_ramp_moat_crossings_stay_dry():
    # (b) the dry bridge holds on every ramp, not just ramp 0
    _, w = painted()
    for ramp in range(ARENA["ramps"]["count"]):
        for i, j in ramp_centerline_vertices(ramp, ARENA["moat"]["inner"], ARENA["moat"]["outer"]):
            assert w[j * (GRID_W + 1) + i] is False, f"ramp {ramp} vertex ({i},{j}) is wet"


def test_nonramp_wall_ring_is_raised():
    # (c) off-ramp (angle 180° is between ramps 2 and 3) the wall ring stands
    # 2 levels above both the court inside and the field outside.
    h, _ = painted()
    assert h[vidx(-1280, 0)] == 0  # r=1280: court floor inside the wall
    assert h[vidx(-1792, 0)] == 2  # r=1792: wall band (1600..1856)
    assert h[vidx(-2560, 0)] == 0  # r=2560: moat bed vertex stays level 0


def test_hillocks_exist_and_stay_low():
    # (d) deterministic level-1 hillocks in the outer field ring; they are
    # nav-blocking mounds, so they must stay level 1 (arrows fly over) and
    # out of the moat approach / gate lanes (asserted via eligibility band)
    h, _ = painted()
    vw = GRID_W + 1
    hillocks = []
    for j in range(GRID_H + 1):
        for i in range(vw):
            if h[j * vw + i] != 1:
                continue
            x, y = ORIGIN[0] + i * CELL, ORIGIN[1] + j * CELL
            if math.sqrt(x * x + y * y) > ARENA["moat"]["outer"]:  # outer field only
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


def _mount_centers():
    m = ARENA["mounts"]
    n = ARENA["ramps"]["count"]
    seg = 2 * math.pi / n
    off = math.radians(m["angleOffsetDeg"])
    return [
        (m["ringRadius"] * math.cos(seg * i + off),
         m["ringRadius"] * math.sin(seg * i + off))
        for i in range(n)
    ]


def test_hillocks_clear_of_mounts():
    # (e) the outer-field hillock band overlaps the mount ring (centers at
    # ringRadius=3600); no level-1 mound may land on a mount footprint, else a
    # nav-blocking mound would sit on a graded mount side.
    h, _ = painted()
    vw = GRID_W + 1
    base = ARENA["mounts"]["baseRadius"]
    centers = _mount_centers()
    found = 0
    for j in range(GRID_H + 1):
        for i in range(vw):
            if h[j * vw + i] != 1:
                continue
            found += 1
            x, y = ORIGIN[0] + i * CELL, ORIGIN[1] + j * CELL
            for cx, cy in centers:
                assert math.hypot(x - cx, y - cy) >= base, (
                    f"hillock ({x:.0f},{y:.0f}) on mount at ({cx:.0f},{cy:.0f})"
                )
    assert found >= 2, "expected hillocks to still be painted around the mounts"
