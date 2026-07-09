"""Height-profile pins for mesh_heights (Phase 3 flatten, War3-fidelity
2026-07-09) — the whole play box is flat field.z; only the box rim wall
grades up outside it. Mirrors arenaManifest.ts heightAt/boxEdgeInset
band-for-band; every probe point here must agree with the TS side."""
import json
import math
import os

import mesh_heights as mh

ARENA = json.load(open(os.path.join(os.path.dirname(__file__), "arena.json")))


def h(x, y):
    return mh.height_at(x, y, ARENA)


def test_center_is_flat_field():
    assert h(0, 0) == ARENA["field"]["z"]


def test_spawn_ring_is_flat_field():
    r = ARENA["spawnRadius"]
    assert h(r, 0) == ARENA["field"]["z"]
    assert h(0, r) == ARENA["field"]["z"]


def test_whole_interior_is_flat_no_plateau_moat_mounts():
    # every probed interior point --- near, far, on-axis, diagonal --- reads
    # the same flat field height; there is no elevated plateau, no moat bed,
    # no field mount anywhere inside the play box.
    for x, y in ((0, 0), (1000, 0), (2700, 0), (3800, 0), (4000, 4000)):
        assert h(x, y) == ARENA["field"]["z"], f"({x},{y}) not flat field"


def test_box_edge_is_still_flat_field():
    # r == play.halfWidth on-axis: box_edge_inset == 0, still inside (>= 0)
    hw = ARENA["play"]["halfWidth"]
    assert mh.box_edge_inset(hw, 0, ARENA) == 0
    assert h(hw, 0) == ARENA["field"]["z"]


def test_removed_bands_have_no_python_surface():
    # the plateau/moat/mount/ramp helpers are gone outright — not merely
    # inert — mirroring arenaManifest.ts's Phase 3 deletions.
    for name in ("mount_centers", "mount_height_at", "_on_ramp_angle"):
        assert not hasattr(mh, name), f"mesh_heights.{name} should be deleted"


def test_axis_point_past_the_box_edge_is_rising_wall():
    # (4310, 0) is just past the box edge (play.halfWidth = 4300) -- the wall
    # band starts climbing here, box-edge keyed.
    assert mh.box_edge_inset(4310, 0, ARENA) < 0
    assert h(4310, 0) > ARENA["field"]["z"]


def test_diagonal_corner_point_is_flat_field_not_a_perch():
    # (4000, 4000): r = sqrt(4000^2+4000^2) ~= 5657, well past the OLD radial
    # rim.outer (4500) -- under the old circular wall this was a permanent
    # elevated rim.z=600 mesa (the exact void-camp perch the leash exists to
    # kill). It sits well inside the rectangular play box on both axes
    # (box_edge_inset = 300 > 0), so it must stay flat field.
    assert mh.box_edge_inset(4000, 4000, ARENA) > 0
    assert h(4000, 4000) == ARENA["field"]["z"]


def test_corner_just_outside_the_box_is_rim():
    # (4400, 4400): both axes exceed halfWidth/halfHeight by 100 -- outside
    # the box on both axes, inside the wall band (rim width = 200).
    assert mh.box_edge_inset(4400, 4400, ARENA) < 0
    assert h(4400, 4400) > ARENA["field"]["z"]


def test_far_beyond_the_box_is_flat_rim_top():
    # (5000, 5000): past rim.outer's wall-width band on both axes -> flat
    # rim.z, box-edge keyed.
    assert h(5000, 5000) == ARENA["rim"]["z"]


def test_rim_wall_slope_blocks():
    # rim wall: inner..outer = 4300..4500, 128 -> 600 (~67 deg, blocks —
    # GridNav rejects slopes over ~45 deg).
    z1, z2 = h(4300, 0), h(4500, 0)
    slope = math.degrees(math.atan2(abs(z2 - z1), 200))
    assert slope > 45
    assert h(4600, 0) == ARENA["rim"]["z"]
