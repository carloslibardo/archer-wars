#!/usr/bin/env python3
"""SPIKE: paint the concentric arena into the seed's CDmeDotaTileGrid.

Reads mapgen/arena.json (exported from src/vscripts/lib/arenaManifest.ts) and
rewrites verticesHeight / verticesWater on the real seed. Go/no-go gate for
Track A: if resourcecompiler accepts the output and Dota renders elevation +
water, procedural terrain is proven end-to-end with no Hammer GUI.

Height values are TILE LEVELS (int). The seed is uniformly 0; the Dota tile
system renders one cliff step per level. Exact world-unit step is confirmed
visually in the spike screenshot.
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import datamodel


def find_tile_grid(el, seen=None):
    """DFS for the CDmeDotaTileGrid element (key 'tileGridData')."""
    if seen is None:
        seen = set()
    if id(el) in seen:
        return None
    seen.add(id(el))
    for k in el.keys():
        v = el[k]
        tn = type(v).__name__
        if tn == "Element":
            if "verticesHeight" in v.keys():
                return v
            r = find_tile_grid(v, seen)
            if r is not None:
                return r
        elif tn == "_ElementArray":
            for e in list(v):
                r = find_tile_grid(e, seen)
                if r is not None:
                    return r
    return None


def is_on_ramp(x, y, arena):
    """Mirror of arenaManifest.ts isOnRamp: dry arcs across the moat band."""
    r = math.sqrt(x * x + y * y)
    if r < arena["moat"]["inner"] or r > arena["moat"]["outer"]:
        return False
    ang = math.atan2(y, x) % (2 * math.pi)
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    # ramp i centered at i*seg; half-width in radians at this radius
    half = (arena["ramps"]["width"] / 2) / r
    for i in range(n):
        d = abs((ang - i * seg + math.pi) % (2 * math.pi) - math.pi)
        if d <= half:
            return True
    return False


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    arena = json.load(open(os.path.join(here, "arena.json")))
    seed = os.path.join(here, "seed", "seed.vmap.txt")
    out = os.path.join(here, "out_terrain.vmap.txt")

    dm = datamodel.load(seed)
    grid_node = None
    world = dm.root.get("world")
    for c in world.get("children"):
        if c.type == "CMapDotaTileGrid":
            grid_node = c
            break
    origin = grid_node["origin"]  # [-8192, -8192, 128]
    g = find_tile_grid(dm.root)
    gw = g.get("gridWidth")
    gh = g.get("gridHeight")
    cell = 16384 / gw  # 256 units
    heights = g.get("verticesHeight")
    water = g.get("verticesWater")
    vw = gw + 1

    n_h = {"plateau": 0, "rim": 0}
    n_w = 0
    for j in range(gh + 1):
        for i in range(vw):
            x = origin[0] + i * cell
            y = origin[1] + j * cell
            r = math.sqrt(x * x + y * y)
            idx = j * vw + i
            if r <= arena["plateau"]["radius"] + arena["plateau"]["cliffBand"]:
                heights[idx] = 2
                n_h["plateau"] += 1
            elif arena["rim"]["inner"] <= r <= arena["rim"]["outer"]:
                heights[idx] = 3
                n_h["rim"] += 1
            if (
                arena["moat"]["inner"] <= r <= arena["moat"]["outer"]
                and not is_on_ramp(x, y, arena)
            ):
                water[idx] = True
                n_w += 1

    dm.write(out, "keyvalues2", 4)
    print(f"wrote {out}: plateau_v={n_h['plateau']} rim_v={n_h['rim']} water_v={n_w}")


if __name__ == "__main__":
    main()
