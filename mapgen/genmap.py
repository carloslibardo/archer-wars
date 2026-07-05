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
    # datamodel.py has no QAngle type; its kv2 "angle" class is Angle.
    ent["angles"] = datamodel.Angle([0, (index * 36) % 360, 0])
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

    dm.write(args.out, "keyvalues2", 4)
    print(f"wrote {args.out}: {args.spawns} spawns at r={args.radius}")


if __name__ == "__main__":
    main()
