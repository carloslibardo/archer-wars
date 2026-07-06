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
    ap.add_argument("--radius", type=float, default=3000.0)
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
            f"terrain: wall_v={counts['wall']} rim_v={counts['rim']} "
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
            # Water plane over the moat: one quad at waterZ spanning the moat
            # extent. Terrain occludes it everywhere the ground is above the
            # waterline (plateau 384, field 128, bridges 128), so it only shows
            # in the moat bed/banks below waterZ — same trick as dota's river.
            water_z = float(arena["moat"]["waterZ"])
            span = 2 * (float(arena["moat"]["outer"]) + 128.0)
            water = meshgen.build_quad_grid(
                1, 1, span, (-span / 2, -span / 2), lambda x, y: water_z
            )
            children.append(
                meshemit.emit_mesh(
                    dm, water, "materials/blends/river001.vmat",
                    node_id=20001, name="aw_water",
                )
            )
            print(f"water plane: z={water_z} span={span}")

    dm.write(args.out, "keyvalues2", 4)
    print(f"wrote {args.out}: {args.spawns} spawns at r={args.radius}")


if __name__ == "__main__":
    main()
