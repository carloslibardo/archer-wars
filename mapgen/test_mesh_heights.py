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
    # full drop happens inside 1464..1656; average grade must exceed 45 deg
    assert slope_deg(1464, 1656, OFF) > 45


def test_ramp_walks_onramp():
    assert slope_deg(1400, 1784, ON) < 45
    # monotonic descent along the lane
    zs = [h(r, 0) for r in range(1400, 1785, 64)]
    assert all(a >= b for a, b in zip(zs, zs[1:]))
    assert zs[0] == 384.0 and zs[-1] == 128.0


def test_moat_banks_wadeable():
    assert slope_deg(1900, 2050, OFF) < 45
    assert slope_deg(2350, 2500, OFF) < 45
    assert h(2200 * OFF[0], 2200 * OFF[1]) == 40.0  # bed


def test_bridge_stays_dry():
    for r in (1950, 2200, 2450):
        assert h(r, 0) == 128.0


def test_rim_blocks():
    assert slope_deg(3200, 3400, OFF) > 45
    assert h(3500 * OFF[0], 3500 * OFF[1]) == 600.0


def test_terrainzones_wall_probe_sees_delta():
    # terrainZones.ts probes x = -(topFlatEnd + cliffDropEnd)/2 = -1560 (mid
    # drop), which is the 180 deg direction (between ramps 2 and 3 — off-ramp).
    wall = h(-1560, 0)
    field = h(2850, 0 - 1e-9)  # FIELD_PROBE_R = (2500+3200)/2, ramp 0 is dry
    assert wall - field >= 64, f"wall={wall} field={field}"


def test_e2e_wall_sample():
    # e2eBots logs wall h at (-1500, 0): inside the flat top overhang
    assert h(-1500, 0) - 128.0 >= 64
