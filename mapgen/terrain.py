"""Paint the concentric arena into a Dota tile grid.

Pure logic over plain sequences — no datamodel import, so it unit-tests on
any machine. Geometry comes exclusively from arena.json (the export of
src/vscripts/lib/arenaManifest.ts), keeping visuals aligned with the
invisible gameplay layer by construction.
"""
import math

PLATEAU_LEVEL = 2
RIM_LEVEL = 3


def is_on_ramp(x, y, arena):
    """Mirror of arenaManifest.ts isOnRamp: dry arcs bridging the moat band."""
    r = math.sqrt(x * x + y * y)
    if r < arena["moat"]["inner"] or r > arena["moat"]["outer"]:
        return False
    ang = math.atan2(y, x) % (2 * math.pi)
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    half = (arena["ramps"]["width"] / 2) / r  # half-width in radians at r
    for i in range(n):
        d = abs((ang - i * seg + math.pi) % (2 * math.pi) - math.pi)
        if d <= half:
            return True
    return False


def paint_terrain(heights, water, arena, origin, cell_size, grid_w, grid_h):
    """Set per-vertex height levels and water flags for the concentric arena.

    heights/water are mutated in place (len == (grid_w+1)*(grid_h+1)).
    Returns {"plateau": n, "rim": n, "water": n} for logging/assertions.
    """
    plateau_r = arena["plateau"]["radius"] + arena["plateau"]["cliffBand"]
    counts = {"plateau": 0, "rim": 0, "water": 0}
    vw = grid_w + 1
    for j in range(grid_h + 1):
        for i in range(vw):
            x = origin[0] + i * cell_size
            y = origin[1] + j * cell_size
            r = math.sqrt(x * x + y * y)
            idx = j * vw + i
            if r <= plateau_r:
                heights[idx] = PLATEAU_LEVEL
                counts["plateau"] += 1
            elif arena["rim"]["inner"] <= r <= arena["rim"]["outer"]:
                heights[idx] = RIM_LEVEL
                counts["rim"] += 1
            if (
                arena["moat"]["inner"] <= r <= arena["moat"]["outer"]
                and not is_on_ramp(x, y, arena)
            ):
                water[idx] = True
                counts["water"] += 1
    return counts
