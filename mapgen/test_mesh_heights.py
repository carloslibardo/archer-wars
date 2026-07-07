"""Slope-profile pins for mesh_heights — every band must sit on the correct
side of the ~45 deg nav walkability line, and the runtime probe points used by
terrainZones.ts / vm-smoke.ps1 must see the expected deltas."""
import json
import math
import os

import mesh_heights as mh

ARENA = json.load(open(os.path.join(os.path.dirname(__file__), "arena.json")))


def h(x, y):
    return mh.height_at(x, y, ARENA)


def slope_deg(r1, r2, x_dir=(1.0, 0.0)):
    """Max slope between two radii sampled along a direction (off-ramp = +x
    rotated to between-ramp angle; ramp 0 centerline = +x)."""
    z1 = h(x_dir[0] * r1, x_dir[1] * r1)
    z2 = h(x_dir[0] * r2, x_dir[1] * r2)
    return math.degrees(math.atan2(abs(z2 - z1), abs(r2 - r1)))


# 36 deg = between ramp 0 (0 deg) and ramp 1 (72 deg) — never in a lane
OFF = (math.cos(math.radians(36)), math.sin(math.radians(36)))
ON = (1.0, 0.0)  # ramp 0 centerline


def test_plateau_top_raised():
    assert h(0, 0) == 384.0
    assert h(1000 * OFF[0], 1000 * OFF[1]) == 384.0


def test_cliff_blocks_offramp():
    # off-ramp drop happens inside topFlatEnd..cliffDropEnd = 1664..1856;
    # average grade must exceed 45 deg (blocks)
    assert slope_deg(1664, 1856, OFF) > 45


def test_ramp_walks_onramp():
    # on-ramp grade runs plateau.radius..rampEnd = 1600..1984
    assert slope_deg(1600, 1984, ON) < 45
    # monotonic descent along the lane
    zs = [h(r, 0) for r in range(1600, 1985, 64)]
    assert all(a >= b for a, b in zip(zs, zs[1:]))
    assert zs[0] == 384.0 and zs[-1] == 128.0


def test_moat_banks_wadeable():
    # banks: inner..bankInEnd = 2400..2550, bankOutStart..outer = 2850..3000
    assert slope_deg(2400, 2550, OFF) < 45
    assert slope_deg(2850, 3000, OFF) < 45
    assert h(2700 * OFF[0], 2700 * OFF[1]) == 40.0  # bed (bankInEnd..bankOutStart)


def test_bridge_stays_dry():
    # dry ramp bridge spans the moat ring (moat.inner..outer = 2400..3000)
    for r in (2500, 2700, 2900):
        assert h(r, 0) == 128.0


def test_rim_blocks():
    # rim wall: inner..outer = 4300..4500, 128 -> 600 (~67 deg, blocks)
    assert slope_deg(4300, 4500, OFF) > 45
    assert h(4600 * OFF[0], 4600 * OFF[1]) == 600.0


def test_terrainzones_wall_probe_sees_delta():
    # terrainZones.ts probes x = -(topFlatEnd + cliffDropEnd)/2 = -1560 (mid
    # drop), which is the 180 deg direction (between ramps 2 and 3 — off-ramp).
    wall = h(-1560, 0)
    field = h(2850, 0 - 1e-9)  # FIELD_PROBE_R = (2500+3200)/2, ramp 0 is dry
    assert wall - field >= 64, f"wall={wall} field={field}"


def test_e2e_wall_sample():
    # e2eBots logs wall h at (-1500, 0): inside the flat top overhang
    assert h(-1500, 0) - 128.0 >= 64


# --- field mounts (map-v2) --------------------------------------------------

def test_mount_top_center_is_high_ground():
    # mount 0 center = ringRadius at angleOffset (18 deg) = (3423.8, 1112.5)
    cx, cy = mh.mount_centers(ARENA)[0]
    assert round(cx, 1) == 3423.8 and round(cy, 1) == 1112.5
    assert h(cx, cy) == 384.0  # flat perch


def test_mount_side_is_walkable_slope():
    # mid-slope (d = 410 from center, between topRadius 250 and baseRadius 570)
    # sits at the lerp midpoint -> ~256, and the whole side walks (< 45 deg)
    cx, cy = mh.mount_centers(ARENA)[0]
    u = (math.cos(math.radians(18)), math.sin(math.radians(18)))
    mid = (cx + 410 * u[0], cy + 410 * u[1])
    assert h(*mid) == 256.0
    # slope from top edge (d=topRadius) to base (d=baseRadius) is < 45 deg
    top_edge = (cx + 250 * u[0], cy + 250 * u[1])
    base_edge = (cx + 570 * u[0], cy + 570 * u[1])
    d = math.hypot(base_edge[0] - top_edge[0], base_edge[1] - top_edge[1])
    dz = abs(h(*base_edge) - h(*top_edge))
    assert math.degrees(math.atan2(dz, d)) < 45


def test_spawn_point_clear_of_mounts():
    # spawns sit on 36-deg multiples; the nearest mount center is 18 deg away
    # (~1130u of arc) so a spawn point is flat field, never on a mount
    assert h(3800, 0) == 128.0
    assert mh.mount_height_at(3800, 0, ARENA) is None


def test_mounts_only_in_outer_field_ring():
    # every mount footprint sits strictly between moat.outer and rim.inner
    for cx, cy in mh.mount_centers(ARENA):
        r = math.hypot(cx, cy)
        assert ARENA["moat"]["outer"] < r - ARENA["mounts"]["baseRadius"]
        assert r + ARENA["mounts"]["baseRadius"] < ARENA["rim"]["inner"]
