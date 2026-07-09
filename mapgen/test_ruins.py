"""Placement-rule tests for ruins.place_ruins — deterministic ruin-cover
dressing that must honour every exclusion (box, spawn ring, shop, ramp
lanes, moat) by construction. Coordinates are NOT re-derived here: they come
straight from arena.json's ``ruins`` list (the single source, written by
arenaManifest.ts/computeRuins via scripts/export-arena.ts) — place_ruins only
attaches a deterministic stock model + yaw for the compiled-map prop."""
import json
import math
import os

from ruins import RUIN_MODELS, SHOP_CLEAR, place_ruins

ARENA = json.load(open(os.path.join(os.path.dirname(__file__), "arena.json")))


def _r(t):
    return math.hypot(t["x"], t["y"])


def test_deterministic():
    # Fixed seed, no random module -> byte-for-byte identical every call.
    assert place_ruins(ARENA) == place_ruins(ARENA)


def test_one_entry_per_arena_ruin():
    ruins = place_ruins(ARENA)
    assert len(ruins) == len(ARENA["ruins"])
    assert len(ruins) > 0


def test_coordinates_match_arena_json_exactly():
    # Single coordinate source: place_ruins must not re-derive x/y/radius —
    # it reads them straight from arena.json.
    ruins = place_ruins(ARENA)
    for placed, src in zip(ruins, ARENA["ruins"]):
        assert placed["x"] == src["x"]
        assert placed["y"] == src["y"]
        assert placed["radius"] == src["radius"]


def test_models_valid_and_yaw_in_range():
    for t in place_ruins(ARENA):
        assert t["model"] in RUIN_MODELS
        assert 0 <= t["yaw"] < 360


def test_inside_the_play_box():
    hw, hh = ARENA["play"]["halfWidth"], ARENA["play"]["halfHeight"]
    for t in place_ruins(ARENA):
        assert abs(t["x"]) + t["radius"] < hw
        assert abs(t["y"]) + t["radius"] < hh


def test_never_in_the_moat():
    m = ARENA["moat"]
    for t in place_ruins(ARENA):
        assert _r(t) - t["radius"] > m["outer"], f"ruin overlaps the moat at r={_r(t):.0f}"


def test_shop_keepout():
    for t in place_ruins(ARENA):
        assert _r(t) - t["radius"] >= SHOP_CLEAR, f"ruin inside shop keep-out at r={_r(t):.0f}"


def test_clear_of_every_spawn_point():
    spawns = ARENA["spawnRadius"]
    n = 10  # matches spawnPositions.ts's 10-slot FFA ring
    for t in place_ruins(ARENA):
        for i in range(n):
            a = 2 * math.pi * i / n
            sx, sy = spawns * math.cos(a), spawns * math.sin(a)
            d = math.hypot(t["x"] - sx, t["y"] - sy)
            assert d > 300 + t["radius"], f"ruin too close to spawn {i} (d={d:.0f})"
