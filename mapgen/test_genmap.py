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


def test_spawn_radius_defaults_from_arena_json(tmp_path):
    """Omitting --radius must derive the spawn ring from arena.json's
    spawnRadius (3800), not a hand-typed CLI default — the 3000 the VM
    buildmap script used to pass hardcoded had drifted from the manifest."""
    import json

    seed = _seed_path()
    out = tmp_path / "out.vmap.txt"
    subprocess.run(
        [sys.executable, GENMAP, "--seed", seed, "--out", str(out),
         "--spawns", "10"],
        check=True, cwd=MAPGEN_DIR,
    )
    text = out.read_text(encoding="utf-8")
    arena_radius = json.load(open(os.path.join(MAPGEN_DIR, "arena.json")))["spawnRadius"]
    # spawn 0 sits at angle 0: origin "x.0 0.0 128.0" with x == arena_radius
    assert f'"{float(arena_radius)} 0.0 128.0"' in text, (
        f"expected a spawn at radius {arena_radius} (from arena.json), "
        "got a different default radius"
    )


def test_minimap_boundary_entities(tmp_path):
    """The map bakes two dota_minimap_boundary point entities at the arena
    rim (±4800 = overview window == cameraBound) so the native minimap window and the
    world agree (2026-07-07 playtest: "map looks infinite"). Runs off the
    fixture seed — boundary emission is unconditional, like the spawn ring."""
    seed = _seed_path()
    out = tmp_path / "out.vmap.txt"
    subprocess.run(
        [sys.executable, GENMAP, "--seed", seed, "--out", str(out),
         "--spawns", "10", "--radius", "3000"],
        check=True, cwd=MAPGEN_DIR,
    )
    text = out.read_text(encoding="utf-8")
    assert text.count("dota_minimap_boundary") == 2, "expected exactly 2 boundary ents"
    # Both corner origins present (kv2 vector attr: "origin" "vector3" "x y z").
    assert '"-4800.0 -4800.0' in text, "min-corner boundary origin missing"
    assert '"4800.0 4800.0' in text, "max-corner boundary origin missing"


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
    # Flat map (Phase 3 flatten): only the box rim band is raised (level 3);
    # the old plateau cliff-ring level (2) and all water are gone outright.
    assert max(heights) == 3
    assert 2 not in heights
    assert not any(water)


def _find_named(dm, name):
    """DFS for an element whose datamodel name == name."""
    seen = set()

    def visit(el):
        if id(el) in seen:
            return None
        seen.add(id(el))
        if getattr(el, "name", None) == name:
            return el
        for k in el.keys():
            v = el[k]
            tn = type(v).__name__
            if tn == "Element":
                r = visit(v)
                if r is not None:
                    return r
            elif tn == "_ElementArray":
                for e in list(v):
                    r = visit(e)
                    if r is not None:
                        return r
        return None

    return visit(dm.root)


def test_mesh_arena_dressing(tmp_path):
    """--mesh arena adds tree + ruin entities and brightens the seed's stock
    lighting rig. The water plane is gone outright (Phase 3 flatten,
    War3-fidelity 2026-07-09) -- the moat it used to render over no longer
    exists."""
    seed = _seed_path()
    if "seed.vmap.txt" not in seed:
        pytest.skip("real seed required")
    out = tmp_path / "out.vmap.txt"
    subprocess.run(
        [sys.executable, GENMAP, "--seed", seed, "--out", str(out),
         "--spawns", "10", "--radius", "3000", "--mesh", "arena"],
        check=True, cwd=MAPGEN_DIR,
    )
    text = out.read_text(encoding="utf-8")

    # Trees: a forest belt of real dota trees with valid shipped models.
    assert text.count('"ent_dota_tree"') > 20
    assert "models/props_tree/tree_oak_00.vmdl" in text

    # Ruins: LoS-cover props, one per arena.json ruins[] entry, same
    # ent_dota_tree class as trees (Phase 2 Task 7/9) — a stock ruin model
    # present, not a tree model.
    import json as _json
    arena_json = _json.load(open(os.path.join(MAPGEN_DIR, "arena.json")))
    assert text.count("aw_ruin_props_") == len(arena_json["ruins"])
    assert "models/props_structures/" in text

    # Lighting brightened: fog-of-war darkness pulled back from the seed's 2.7,
    # fog pushed out from ~1000/1250 to 3000. kv2 string attrs write as
    # "key" "string" "value".
    assert '"fow_darkess_day" "string" "1.0"' in text
    assert '"fogstart" "string" "3000"' in text
    assert '"2.700000"' not in text  # every gloomy fow value overridden

    # No water plane (Phase 3 flatten): the moat it used to render over is
    # gone, so aw_water must not be emitted at all.
    import datamodel
    dm = datamodel.load(str(out))
    water = _find_named(dm, "aw_water")
    assert water is None, "aw_water mesh should be gone (Phase 3 flatten)"
