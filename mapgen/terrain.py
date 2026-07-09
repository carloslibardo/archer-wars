"""Paint the concentric arena into a Dota tile grid.

Pure logic over plain sequences — no datamodel import, so it unit-tests on
any machine. Geometry comes exclusively from arena.json (the export of
src/vscripts/lib/arenaManifest.ts), keeping visuals aligned with the
invisible gameplay layer by construction.
"""
import math

from mesh_heights import box_edge_inset

WALL_LEVEL = 2
RIM_LEVEL = 3
HILLOCK_LEVEL = 1


def _within_ramp_angle(x, y, arena, half_width):
    """True when the point is within half_width units (measured along the arc
    at the point's radius) of any ramp centerline angle."""
    r = math.sqrt(x * x + y * y)
    if r <= 0:
        return True
    ang = math.atan2(y, x) % (2 * math.pi)
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    half = half_width / r  # half-width in radians at r
    for i in range(n):
        d = abs((ang - i * seg + math.pi) % (2 * math.pi) - math.pi)
        if d <= half:
            return True
    return False


def is_on_ramp(x, y, arena):
    """Mirror of arenaManifest.ts isOnRamp: ramp arcs across their full span —
    from just off the court edge, through the flat gate corridor in the wall
    ring, across the dry moat bridge."""
    r = math.sqrt(x * x + y * y)
    if r <= arena["plateau"]["radius"] or r > arena["moat"]["outer"]:
        return False
    half = arena["ramps"]["width"] / 2 + arena["ramps"]["shoulder"]
    return _within_ramp_angle(x, y, arena, half)


def _cell_hash(i, j):
    """Deterministic per-cell hash in [0, 100). Pure arithmetic (spatial-hash
    primes + murmur-style finalizer), no random module state — mapgen output
    is reproducible byte-for-byte."""
    h = ((i * 73856093) ^ (j * 19349663)) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 0x5BD1E995) & 0xFFFFFFFF
    h ^= h >> 15
    return h % 100


def _hillock_eligible(x, y, arena):
    """Vertex may join a hillock: outer field ring only, clear of the moat
    approach, the spawn ring, and every ramp lane (+margin). Hillocks are
    nav-blocking mounds (any level change blocks Dota tile-grid pathing), so
    they stay out of the moat approach and gate lanes where they would choke
    the only routes."""
    r = math.sqrt(x * x + y * y)
    band_in = arena["moat"]["outer"] + arena["hillocks"]["moatClearance"]
    band_out = arena["spawnRadius"] - arena["hillocks"]["spawnClearance"]
    if not (band_in < r < band_out):
        return False
    lane = (arena["ramps"]["width"] / 2 + arena["ramps"]["shoulder"]
            + arena["hillocks"]["rampLaneClearance"])
    if _within_ramp_angle(x, y, arena, lane):
        return False
    # Field mounts overlap this outer-field band (centers at ringRadius);
    # keep hillocks off every mount footprint so a mound never lands on a
    # graded mount side (same clear-the-obstacle rule as ramp lanes).
    return not _near_mount(x, y, arena)


def _near_mount(x, y, arena):
    """True when (x, y) lies on a field mount footprint (flat top + graded
    side). Mirror of mesh_heights.mount_centers placement; no-op when the
    arena export predates mounts."""
    m = arena.get("mounts")
    if not m:
        return False
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    offset = math.radians(m["angleOffsetDeg"])
    cx0, cy0 = arena["center"]
    base = m["baseRadius"]
    for i in range(n):
        a = seg * i + offset
        cx = cx0 + m["ringRadius"] * math.cos(a)
        cy = cy0 + m["ringRadius"] * math.sin(a)
        if math.sqrt((x - cx) ** 2 + (y - cy) ** 2) < base:
            return True
    return False


def _paint_hillocks(heights, water, arena, origin, cell_size, grid_w, grid_h):
    """Sprinkle level-1 hillocks over ~ratePct% of eligible field vertices.

    Each hillock is a tangential PAIR of adjacent vertices raised to level 1:
    a one-cell-wide ridge that units walk AROUND (level changes block nav) —
    scattered cover/obstacles in the outer field ring. Returns the number of
    ridges painted.
    """
    vw = grid_w + 1
    rate = arena["hillocks"]["ratePct"]
    painted = 0
    for j in range(grid_h + 1):
        for i in range(vw):
            if _cell_hash(i, j) >= rate:
                continue
            x = origin[0] + i * cell_size
            y = origin[1] + j * cell_size
            if not _hillock_eligible(x, y, arena):
                continue
            # Partner = the orthogonal neighbor closest in radius (most
            # tangential), so the ridge hugs the ring and fits the band.
            r = math.sqrt(x * x + y * y)
            cands = []
            if i + 1 <= grid_w:
                cands.append((i + 1, j, math.sqrt((x + cell_size) ** 2 + y * y)))
            if j + 1 <= grid_h:
                cands.append((i, j + 1, math.sqrt(x * x + (y + cell_size) ** 2)))
            cands = [c for c in cands if _hillock_eligible(
                origin[0] + c[0] * cell_size, origin[1] + c[1] * cell_size, arena)]
            if not cands:
                continue  # keep ridges ≥ 2 vertices — skip lone peaks
            pi, pj, _ = min(cands, key=lambda c: abs(c[2] - r))
            for vi, vj in ((i, j), (pi, pj)):
                idx = vj * vw + vi
                if heights[idx] == 0 and not water[idx]:
                    heights[idx] = HILLOCK_LEVEL
            painted += 1
    return painted


def paint_terrain(heights, water, arena, origin, cell_size, grid_w, grid_h):
    """Set per-vertex height levels and water flags for the concentric arena.

    heights/water are mutated in place (len == (grid_w+1)*(grid_h+1)).
    Returns {"plateau": n, "rim": n, "water": n, "hillocks": n} for
    logging/assertions.
    """
    # Wall ring: the court stays FLAT (level 0 — GridNav rejects every level
    # transition without edit-time ramp tiles, see arenaManifest.ts) and the
    # cliffBand becomes a raised level-2 wall with flat gate corridors at the
    # ramp angles. Painted lane = manifest half-width incl. its quantization
    # shoulder — identical to is_on_ramp, so gameplay zones and painted
    # heights agree across the whole lane (no walkable-but-arrow-blocked seam).
    # LEGACY tile-grid path (--terrain): superseded by --mesh arena. cliffBand
    # left the manifest with the mesh pivot; derive the wall band from the
    # mesh cliff constants when absent.
    wall_in = arena["plateau"]["radius"]
    cliff_band = arena["plateau"].get(
        "cliffBand", arena["plateau"]["cliffDropEnd"] - arena["plateau"]["radius"]
    )
    wall_out = wall_in + cliff_band
    lane_half = arena["ramps"]["width"] / 2 + arena["ramps"]["shoulder"]
    # Rim wall band, box-edge keyed (War3-fidelity 2026-07-09, Task 5.5): the
    # inner plateau wall_in/wall_out band above stays radial (small r, well
    # inside the box), but the OUTER rim band now follows arena["play"]'s
    # rectangle, not a circle — mirrors arenaManifest.ts/mesh_heights.py.
    rim_width = arena["rim"]["outer"] - arena["rim"]["inner"]
    vw = grid_w + 1
    for j in range(grid_h + 1):
        for i in range(vw):
            x = origin[0] + i * cell_size
            y = origin[1] + j * cell_size
            r = math.sqrt(x * x + y * y)
            idx = j * vw + i
            if wall_in <= r <= wall_out and not _within_ramp_angle(x, y, arena, lane_half):
                heights[idx] = WALL_LEVEL
            elif -rim_width <= box_edge_inset(x, y, arena) <= 0:
                heights[idx] = RIM_LEVEL
            if (
                arena["moat"]["inner"] <= r <= arena["moat"]["outer"]
                and not is_on_ramp(x, y, arena)
            ):
                water[idx] = True
    hillocks = _paint_hillocks(heights, water, arena, origin, cell_size, grid_w, grid_h)
    return {
        "wall": sum(1 for v in heights if v == WALL_LEVEL),
        "rim": sum(1 for v in heights if v == RIM_LEVEL),
        "water": sum(1 for v in water if v),
        "hillocks": hillocks,
    }
