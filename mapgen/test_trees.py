"""Placement-rule tests for trees.place_trees — deterministic dressing that
must honour every exclusion (shop, rim) by construction.

Phase 3 flatten (War3-fidelity 2026-07-09): the moat, ramp lane corridors,
and field mounts this module used to exclude around are gone outright, and
so is the old plateau-edge grove (tag 1) — no flat-map equivalent exists.
Density is otherwise untouched (that's Task P3-3); these tests assert the
surviving bands still work, not new coverage targets.
"""
import json
import math
import os

from trees import SHOP_CLEAR, TREE_MODELS, in_lane, near_mount, place_trees

ARENA = json.load(open(os.path.join(os.path.dirname(__file__), "arena.json")))


def _r(t):
    return math.hypot(t["x"], t["y"])


def test_deterministic():
    # Fixed seed, no random module -> byte-for-byte identical every call.
    assert place_trees(ARENA) == place_trees(ARENA)


def test_nonempty_and_models_valid():
    ts = place_trees(ARENA)
    assert len(ts) > 20, f"expected a forest belt, got {len(ts)} trees"
    assert all(t["model"] in TREE_MODELS for t in ts)
    assert all(0 <= t["yaw"] < 360 for t in ts)


def test_shop_keepout():
    for t in place_trees(ARENA):
        assert _r(t) >= SHOP_CLEAR, f"tree inside shop keep-out at r={_r(t):.0f}"


def test_in_lane_and_near_mount_are_permanent_noops():
    # ramps/mounts are gone outright (Phase 3 flatten) -- these helpers must
    # never gate a placement again.
    assert in_lane(1234, 5678, ARENA, 999) is False
    assert near_mount(1234, 5678, ARENA) is False


def test_field_belt_inside_the_box():
    hw, hh = ARENA["play"]["halfWidth"], ARENA["play"]["halfHeight"]
    for t in place_trees(ARENA):
        if t["tag"] != 0:
            continue
        assert abs(t["x"]) <= hw and abs(t["y"]) <= hh


def test_plateau_grove_removed():
    # tag 1 (old plateau-edge grove) has no flat-map replacement -- must not
    # appear in the output at all.
    tags = {t["tag"] for t in place_trees(ARENA)}
    assert 1 not in tags, "plateau-edge grove (tag 1) should be gone"
    assert 0 in tags, "field forest belt (tag 0) should still be present"


def test_perimeter_belt_hugs_the_box():
    hw, hh = ARENA["play"]["halfWidth"], ARENA["play"]["halfHeight"]
    trees = place_trees(ARENA)
    # some trees must sit in the outer 400u band on each edge (dense War3
    # forest wall hugging the rectangular boundary, not the old circular rim)
    near_edge = [t for t in trees if abs(abs(t["x"]) - hw) < 400 or abs(abs(t["y"]) - hh) < 400]
    assert len(near_edge) > 20
    # none outside the box
    assert all(abs(t["x"]) <= hw and abs(t["y"]) <= hh for t in trees)


def test_perimeter_belt_is_denser_than_the_pre_p3_3_single_row():
    # Task P3-3 (Carlos: "denser tree wall" — the pre-flatten perimeter belt
    # was a single 220u-spaced row and read as scattered dots with gaps, not
    # a solid War3 wall). The old single-row belt placed 144 tag-2 trees on
    # this exact arena.json; require a solid multiple of that.
    trees = place_trees(ARENA)
    perimeter = [t for t in trees if t["tag"] == 2]
    assert len(perimeter) > 300, (
        f"perimeter belt only has {len(perimeter)} trees -- too sparse to "
        "read as a solid wall"
    )


def test_perimeter_belt_has_multiple_rows():
    # A solid wall needs depth, not just a single line hugging the edge --
    # assert trees exist at more than one distinct distance-from-wall band.
    hw, hh = ARENA["play"]["halfWidth"], ARENA["play"]["halfHeight"]
    trees = [t for t in place_trees(ARENA) if t["tag"] == 2]
    # depth into the box from whichever wall is nearer (only meaningful for
    # trees that actually hug an edge, i.e. within 700u of it)
    depths = [
        min(hw - abs(t["x"]), hh - abs(t["y"]))
        for t in trees
        if min(hw - abs(t["x"]), hh - abs(t["y"])) < 700
    ]
    assert any(d < 220 for d in depths), "no shallow row (near the wall)"
    assert any(d > 350 for d in depths), "no deep row (multiple rows expected)"


def test_corner_clusters_are_denser_than_the_pre_p3_3_baseline():
    # The old corner clusters placed 19 tag-3 trees total across all 4
    # corners on this exact arena.json; require a solid multiple of that so
    # the corners read as filled, not dotted.
    trees = place_trees(ARENA)
    corners = [t for t in trees if t["tag"] == 3]
    assert len(corners) > 50, f"corner clusters only have {len(corners)} trees"


def test_center_of_the_arena_stays_clear_for_combat():
    # Carlos: "Keep the CENTER of the arena clear for combat (open
    # clearing) -- only the perimeter should be dense." No tree of any tag
    # may sit inside a generous open-ground radius around dead-center.
    trees = place_trees(ARENA)
    assert all(_r(t) >= 1200 for t in trees), (
        "a tree was placed inside the center clearing (r < 1200)"
    )


def test_perimeter_belt_tag_present():
    tags = {t["tag"] for t in place_trees(ARENA)}
    assert 2 in tags, "rectangular perimeter belt empty"


def test_corners_have_trees():
    # Finding 2 (Phase 1 Task 5.5): _box_perimeter_band's edge slots each walk
    # a single axis at the fixed inset, so the (halfWidth-inset, halfWidth] x
    # (halfHeight-inset, halfHeight] square at each true corner (and its 3
    # mirrors) is never reached by either adjacent edge -- a ~250u treeless
    # gap in an otherwise-solid forest wall. _corner_clusters (tag 3) closes
    # it; assert every corner square actually has a tree in it.
    hw, hh = ARENA["play"]["halfWidth"], ARENA["play"]["halfHeight"]
    inset = 250.0  # must match the inset _box_perimeter_band/_corner_clusters use
    trees = place_trees(ARENA)
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        corner = [t for t in trees if sx * t["x"] > hw - inset and sy * t["y"] > hh - inset]
        assert corner, f"corner ({sx},{sy}) is treeless"
