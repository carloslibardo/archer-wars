"""Placement-rule tests for trees.place_trees — deterministic dressing that
must honour every exclusion (shop, moat, ramp lanes, rim) by construction."""
import json
import math
import os

from mesh_heights import mount_centers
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


def test_never_in_the_moat():
    m = ARENA["moat"]
    for t in place_trees(ARENA):
        r = _r(t)
        assert not (m["inner"] <= r <= m["outer"]), f"tree in moat ring r={r:.0f}"


def test_ramp_lane_corridors_clear():
    for t in place_trees(ARENA):
        r = _r(t)
        assert not in_lane(t["x"], t["y"], ARENA, r), (
            f"tree blocks a ramp lane at ({t['x']:.0f},{t['y']:.0f})"
        )


def test_bands_only_plateau_edge_or_field_belt():
    # tag 2 (box perimeter belt, Phase 1 Task 5) and tag 3 (corner clusters,
    # Task 5.5) reach past the old circular belt_out near the box corners by
    # design — the rectangular wall follows the box, not a ring. They're
    # covered separately by test_perimeter_belt_hugs_the_box and
    # test_corners_have_trees (both stay inside arena["play"]).
    plateau = ARENA["plateau"]["radius"]
    belt_in = ARENA["moat"]["outer"]
    belt_out = ARENA["rim"]["inner"]
    for t in place_trees(ARENA):
        if t["tag"] in (2, 3):
            continue
        r = _r(t)
        on_plateau = r < plateau
        in_belt = belt_in < r < belt_out
        assert on_plateau or in_belt, f"tree out of band at r={r:.0f}"


def test_no_tree_on_a_mount():
    # no trunk lands on a mount footprint (flat top + graded side); a tree on a
    # tilted mount side would float/clip. baseRadius clearance, exact.
    base = ARENA["mounts"]["baseRadius"]
    centers = mount_centers(ARENA)
    for t in place_trees(ARENA):
        for cx, cy in centers:
            assert math.hypot(t["x"] - cx, t["y"] - cy) >= base, (
                f"tree at ({t['x']:.0f},{t['y']:.0f}) on mount ({cx:.0f},{cy:.0f})"
            )
        assert not near_mount(t["x"], t["y"], ARENA)


def test_both_bands_populated():
    ts = place_trees(ARENA)
    tags = {t["tag"] for t in ts}
    assert 0 in tags, "field forest belt empty"
    assert 1 in tags, "plateau-edge ring empty"


def test_perimeter_belt_hugs_the_box():
    hw, hh = ARENA["play"]["halfWidth"], ARENA["play"]["halfHeight"]
    trees = place_trees(ARENA)
    # some trees must sit in the outer 400u band on each edge (dense War3
    # forest wall hugging the rectangular boundary, not the old circular rim)
    near_edge = [t for t in trees if abs(abs(t["x"]) - hw) < 400 or abs(abs(t["y"]) - hh) < 400]
    assert len(near_edge) > 20
    # none outside the box
    assert all(abs(t["x"]) <= hw and abs(t["y"]) <= hh for t in trees)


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
