#!/usr/bin/env python3
"""Archer Wars arena generator (design spec §5, pipeline step 3).

Reads a keyvalues2 (text) .vmap seed exported by Hammer/dmxconvert, places N
spawn entities in a radial ring, writes keyvalues2 back out. The output is
converted to binary v4 with dmxconvert and compiled with resourcecompiler on
the VM (Tasks E1/E3) — this script never needs Dota installed.
"""
import argparse
import math
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import datamodel  # vendored: Artfunkel/BlenderSourceTools (see file header)


def find_world(dm):
    """CMapRootElement -> 'world' attribute (CMapWorld). See mapgen/NOTES.md."""
    root = dm.root
    world = root.get("world")
    if world is None:
        raise SystemExit("seed has no root 'world' element — wrong file?")
    return world


def _find_tile_data(dm, seen=None):
    """DFS for the CDmeDotaTileGrid data element (key 'verticesHeight').

    Mirrors spike_terrain.find_tile_grid (superseded by --terrain below).
    """
    if seen is None:
        seen = set()

    def visit(el):
        if id(el) in seen:
            return None
        seen.add(id(el))
        for k in el.keys():
            v = el[k]
            tn = type(v).__name__
            if tn == "Element":
                if "verticesHeight" in v.keys():
                    return v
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


# Seed lighting brightening (task: map reads dark/murky-teal, fog too heavy).
# The real seed carries a stock dota day/night rig (ent_dota_lightinfo +
# env_fog_controller + env_global_light + env_tonemap_controller) that genmap
# preserves untouched. Its defaults are gloomy: fog-of-war darkness 2.7 with a
# near-black teal fow tint, and fog that starts at ~1000-1250u — inside a
# compact ~3400u-radius arena the whole field washes out. We rewrite only the
# darkness-driving keys in place, so the fix is reproducible through the VM
# rebuild (values are dota-typical readable daylight; classname-keyed so it is
# robust to node ordering).
LIGHT_OVERRIDES = {
    "ent_dota_lightinfo": {
        "fow_darkess_day": "1.0",
        "fow_darkess_night": "1.0",
        "fow_color_day": "0.6 0.75 0.9",
        "fow_color_night": "0.6 0.75 0.9",
        "fog_start_day": "3000",
        "fog_start_night": "3000",
        "fog_end_day": "9000",
        "fog_end_night": "9000",
        "color_day": "255 240 220 0",
        "color_night": "255 240 220 0",
        "ambient_scale_day": "2.0",
        "ambient_scale_night": "2.0",
    },
    "env_fog_controller": {
        "fogstart": "3000",
        "fogend": "9000",
        "fogmaxdensity": "0.35",
        "fogcolor": "205 228 245 255",
    },
    "env_global_light": {
        "color": "255 240 220 0",
        "fow_darkness": "1.0",
    },
    "env_tonemap_controller": {
        "MinExposure": "0.5",
    },
}


def apply_light_overrides(dm):
    """Rewrite the seed's darkness-driving lighting keys in place (see
    LIGHT_OVERRIDES). Returns {classname: count} for logging/assertions."""
    applied = {}
    seen = set()

    def visit(el):
        if id(el) in seen:
            return
        seen.add(id(el))
        for k in el.keys():
            v = el[k]
            tn = type(v).__name__
            if tn == "Element":
                if k == "entity_properties" and "classname" in v.keys():
                    ov = LIGHT_OVERRIDES.get(v["classname"])
                    if ov:
                        for key, val in ov.items():
                            v[key] = val
                        applied[v["classname"]] = applied.get(v["classname"], 0) + 1
                else:
                    visit(v)
            elif tn == "_ElementArray":
                for e in list(v):
                    visit(e)

    visit(dm.root)
    return applied


def make_tree(dm, x, y, z, index, model, yaw):
    """A real dota tree (ent_dota_tree: collision, blocks fog-of-war,
    destructible). Attribute set mirrors make_spawn (proven to compile) plus
    the required Studiomodel 'model' key — ent_dota_tree has no FGD default."""
    ent = dm.add_element(f"aw_tree_{index}", "CMapEntity", id=uuid.uuid4())
    ent["nodeID"] = 30000 + index
    ent["referenceID"] = datamodel.UInt64(0)
    ent["origin"] = datamodel.Vector3([x, y, z])
    ent["angles"] = datamodel.QAngle([0, yaw, 0])
    ent["scales"] = datamodel.Vector3([1, 1, 1])
    props = dm.add_element(f"aw_tree_props_{index}", "EditGameClassProps", id=uuid.uuid4())
    props["classname"] = "ent_dota_tree"
    props["model"] = model
    ent["entity_properties"] = props
    return ent


def make_ruin(dm, x, y, z, index, model, yaw):
    """A LoS-cover ruin (War3-fidelity 2026-07-09, Phase 2 decision 3) — the
    SAME ent_dota_tree entity class as make_tree (collision, blocks
    fog-of-war, destructible; proven compiling on the VM 2026-07-05), just a
    stock ruin/rubble model instead of a tree. Reuses the codebase's one
    proven vision-blocking mechanism rather than inventing a second one; the
    node-ID band (50000+) keeps ruins from colliding with tree/spawn/minimap
    node IDs."""
    ent = dm.add_element(f"aw_ruin_{index}", "CMapEntity", id=uuid.uuid4())
    ent["nodeID"] = 50000 + index
    ent["referenceID"] = datamodel.UInt64(0)
    ent["origin"] = datamodel.Vector3([x, y, z])
    ent["angles"] = datamodel.QAngle([0, yaw, 0])
    ent["scales"] = datamodel.Vector3([1, 1, 1])
    props = dm.add_element(f"aw_ruin_props_{index}", "EditGameClassProps", id=uuid.uuid4())
    props["classname"] = "ent_dota_tree"
    props["model"] = model
    ent["entity_properties"] = props
    return ent


# Native minimap window: Dota derives the minimap's world extent from the two
# `dota_minimap_boundary` point entities (min-corner + max-corner). Without them
# the client falls back to the full playable-area guess and the minimap reads as
# an oversized, off-scale window — "the map looks infinite" (2026-07-07
# playtest). ±MINIMAP_BOUNDARY matches the overview-texture window (gen_minimap.py
# HALF=4800 == cameraBound) so the in-client minimap icon extent registers exactly
# with the rendered PNG — the whole box rim + corners fit without cropping or
# misscale (aligned 2026-07-09 with the rectangular-rim overview re-crop).
MINIMAP_BOUNDARY = 4800.0


def make_minimap_boundary(dm, x, y, corner):
    """A dota_minimap_boundary point entity. `corner` is 'min'/'max' — one of
    each defines the minimap window's world rectangle. Same minimal CMapEntity
    attribute set as make_spawn (proven to compile)."""
    ent = dm.add_element(f"aw_mmbound_{corner}", "CMapEntity", id=uuid.uuid4())
    ent["nodeID"] = 40000 if corner == "min" else 40001
    ent["referenceID"] = datamodel.UInt64(0)
    ent["origin"] = datamodel.Vector3([x, y, 128.0])
    ent["angles"] = datamodel.QAngle([0, 0, 0])
    ent["scales"] = datamodel.Vector3([1, 1, 1])
    props = dm.add_element(f"aw_mmbound_props_{corner}", "EditGameClassProps", id=uuid.uuid4())
    props["classname"] = "dota_minimap_boundary"
    ent["entity_properties"] = props
    return ent


def make_spawn(dm, x, y, z, index):
    ent = dm.add_element(f"aw_spawn_{index}", "CMapEntity", id=uuid.uuid4())
    # Minimal CMapEntity attribute set — copy the exact attribute names from
    # an existing entity in the seed (NOTES.md documents them); the crucial
    # parts are origin and the entity_properties targetname/classname.
    # nodeID/referenceID mirror the seed's entity attribute set; nodeIDs are
    # offset high to avoid colliding with Hammer-assigned ones.
    ent["nodeID"] = 10000 + index
    ent["referenceID"] = datamodel.UInt64(0)
    ent["origin"] = datamodel.Vector3([x, y, z])
    # Source-2 vmap kv2 only accepts "qangle" for entity angles; plain
    # "angle" makes dmxconvert parse it as an element type and abort.
    ent["angles"] = datamodel.QAngle([0, (index * 36) % 360, 0])
    ent["scales"] = datamodel.Vector3([1, 1, 1])
    props = dm.add_element(f"aw_spawn_props_{index}", "EditGameClassProps", id=uuid.uuid4())
    props["classname"] = "info_player_start_dota"
    ent["entity_properties"] = props
    return ent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--spawns", type=int, default=10)
    # Default derived from arena.json's spawnRadius below (not a hand-typed
    # constant) — spawn geometry is derived from arena.json; do not
    # hand-pass divergent numbers. --radius stays available to override for
    # ad-hoc local runs.
    ap.add_argument("--radius", type=float, default=None)
    ap.add_argument("--terrain", action="store_true")
    ap.add_argument(
        "--mesh",
        choices=["flat", "arena"],
        help="replace the Dota tile grid with generated CMapMesh terrain "
        "(flat: uniform z=128 spike; arena: heights from arena.json)",
    )
    ap.add_argument(
        "--arena",
        default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "arena.json"),
    )
    args = ap.parse_args()

    if args.radius is None:
        import json as _json

        with open(args.arena) as f:
            args.radius = float(_json.load(f)["spawnRadius"])

    dm = datamodel.load(args.seed)
    world = find_world(dm)
    children = world.get("children")
    if children is None:
        raise SystemExit("world has no children array")

    for i in range(args.spawns):
        angle = (2 * math.pi / args.spawns) * i
        x = args.radius * math.cos(angle)
        y = args.radius * math.sin(angle)
        children.append(make_spawn(dm, x, y, 128.0, i))

    # Minimap window corners — unconditional (like the spawn ring), so the
    # native minimap matches the world regardless of --terrain/--mesh mode.
    children.append(make_minimap_boundary(dm, -MINIMAP_BOUNDARY, -MINIMAP_BOUNDARY, "min"))
    children.append(make_minimap_boundary(dm, MINIMAP_BOUNDARY, MINIMAP_BOUNDARY, "max"))

    if args.terrain:
        import json as _json
        import terrain as _terrain

        arena = _json.load(open(args.arena))
        grid_node = next(
            c for c in world.get("children") if c.type == "CMapDotaTileGrid"
        )
        data = _find_tile_data(dm)
        gw, gh = data.get("gridWidth"), data.get("gridHeight")
        origin = grid_node["origin"]
        cell = 16384.0 / gw
        counts = _terrain.paint_terrain(
            data.get("verticesHeight"), data.get("verticesWater"),
            arena, (origin[0], origin[1]), cell, gw, gh,
        )
        print(
            f"terrain: rim_v={counts['rim']} "
            f"water_v={counts['water']} hillocks={counts['hillocks']}"
        )

    if args.mesh:
        import json as _json

        import meshemit
        import meshgen

        # Tile grid and mesh terrain are mutually exclusive ground providers;
        # leaving both would z-fight and double-generate nav.
        for g in [c for c in list(children) if c.type == "CMapDotaTileGrid"]:
            children.remove(g)

        if args.mesh == "flat":
            height_fn = lambda x, y: 128.0  # noqa: E731 — spike profile
        else:
            import mesh_heights

            arena = _json.load(open(args.arena))
            height_fn = mesh_heights.make_height_fn(arena)

        mesh = meshgen.build_quad_grid(64, 64, 256.0, (-8192.0, -8192.0), height_fn)
        node = meshemit.emit_mesh(
            dm, mesh, "materials/blends/stone_path009.vmat", node_id=20000
        )
        children.append(node)
        print(
            f"mesh terrain ({args.mesh}): verts={mesh['numVertices']} "
            f"faces={mesh['numFaces']} halfedges={mesh['numHalfEdges']}"
        )

        if args.mesh == "arena":
            # No water plane (Phase 3 flatten, War3-fidelity 2026-07-09): the
            # moat/river is gone, so there is nothing left to raise a water
            # quad over — the flat field + box rim wall from the mesh grid
            # above is the whole ground.

            # Brighten the stock dota lighting rig the seed carries (fog too
            # heavy, fog-of-war too dark) so the field is readable + dynamic.
            applied = apply_light_overrides(dm)
            print(f"lighting: brightened {applied}")

            # Scatter real dota trees for dressing (deterministic; clears the
            # shop and rim per trees.place_trees).
            import trees as _trees

            placements = _trees.place_trees(arena)
            for i, t in enumerate(placements):
                z = height_fn(t["x"], t["y"])
                children.append(
                    make_tree(dm, t["x"], t["y"], z, i, t["model"], t["yaw"])
                )
            print(f"trees: placed {len(placements)}")

            # LoS-cover ruins (Phase 2, War3-fidelity 2026-07-09) — coordinates
            # come straight from arena.json's `ruins` list (single source,
            # shared with the runtime arrow/vision blocker), place_ruins only
            # attaches a deterministic stock model + yaw.
            import ruins as _ruins

            ruin_placements = _ruins.place_ruins(arena)
            for i, r in enumerate(ruin_placements):
                z = height_fn(r["x"], r["y"])
                children.append(
                    make_ruin(dm, r["x"], r["y"], z, i, r["model"], r["yaw"])
                )
            print(f"ruins: placed {len(ruin_placements)}")

    dm.write(args.out, "keyvalues2", 4)
    print(f"wrote {args.out}: {args.spawns} spawns at r={args.radius}")


if __name__ == "__main__":
    main()
