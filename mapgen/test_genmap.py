# mapgen/test_genmap.py — run: python3 -m pytest mapgen/test_genmap.py -q
import os
import subprocess
import sys

import pytest

MAPGEN_DIR = os.path.dirname(os.path.abspath(__file__))
GENMAP = os.path.join(MAPGEN_DIR, "genmap.py")

sys.path.insert(0, MAPGEN_DIR)
from genmap import _find_tile_data  # noqa: E402


def _seed_path():
    """Prefer the real seed export; fall back to the tiny hand-written fixture."""
    real = os.path.join(MAPGEN_DIR, "seed", "seed.vmap.txt")
    if os.path.exists(real):
        return real
    return os.path.join(MAPGEN_DIR, "seed", "fixture.vmap.txt")


def test_spawn_ring_places_ten_spawns(tmp_path):
    seed = _seed_path()
    out = tmp_path / "out.vmap.txt"
    subprocess.run(
        [sys.executable, GENMAP, "--seed", seed, "--out", str(out),
         "--spawns", "10", "--radius", "3000"],
        check=True, cwd=MAPGEN_DIR,
    )
    text = out.read_text(encoding="utf-8")
    count = text.count("info_player_start_dota")
    assert count >= 10, f"expected >=10 spawn entities, found {count}"


def test_terrain_flag_paints_grid(tmp_path):
    seed = _seed_path()
    if "seed.vmap.txt" not in seed:
        pytest.skip("real seed required")
    out = tmp_path / "out.vmap.txt"
    subprocess.run(
        [sys.executable, GENMAP, "--seed", seed, "--out", str(out),
         "--spawns", "10", "--radius", "3000", "--terrain"],
        check=True, cwd=MAPGEN_DIR,
    )
    import datamodel
    dm = datamodel.load(str(out))
    g = _find_tile_data(dm)  # DFS helper mirroring spike_terrain.find_tile_grid
    heights = list(g.get("verticesHeight"))
    water = list(g.get("verticesWater"))
    # wall ring only (court is flat by design): ~27 level-2 vertices after
    # the 5 gate corridors are carved out of the band
    assert max(heights) == 3 and heights.count(2) > 20
    assert sum(1 for b in water if b) > 50
