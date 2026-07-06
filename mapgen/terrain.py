"""Paint the concentric arena into a Dota tile grid.

Pure logic over plain sequences — no datamodel import, so it unit-tests on
any machine. Geometry comes exclusively from arena.json (the export of
src/vscripts/lib/arenaManifest.ts), keeping visuals aligned with the
invisible gameplay layer by construction.
"""
import math

PLATEAU_LEVEL = 2
RIM_LEVEL = 3
RAMP_LANDING_LEVEL = 1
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
    """Mirror of arenaManifest.ts isOnRamp: ramp arcs across their full graded
    span — from just off the plateau top, down the graded landing, across the
    dry moat bridge."""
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
    approach, the spawn ring, and every ramp lane (+margin). The inner field
    ring is never eligible — a level-1 bump beside the plateau cliff would
    create a walkable 0→1→2 staircase that bypasses the ramps."""
    r = math.sqrt(x * x + y * y)
    band_in = arena["moat"]["outer"] + arena["hillocks"]["moatClearance"]
    band_out = arena["spawnRadius"] - arena["hillocks"]["spawnClearance"]
    if not (band_in < r < band_out):
        return False
    lane = (arena["ramps"]["width"] / 2 + arena["ramps"]["shoulder"]
            + arena["hillocks"]["rampLaneClearance"])
    return not _within_ramp_angle(x, y, arena, lane)


def _paint_hillocks(heights, water, arena, origin, cell_size, grid_w, grid_h):
    """Sprinkle level-1 hillocks over ~ratePct% of eligible field vertices.

    Each hillock is a tangential PAIR of adjacent vertices raised to level 1:
    a one-cell-wide flat ridge with a walkable 1-level slope on every side
    (the field only ever holds levels 0 and 1, so merging blobs stay ≤ 1
    level per cell too). Returns the number of ridges painted.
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
    plateau_r = arena["plateau"]["radius"] + arena["plateau"]["cliffBand"]
    grade_in = arena["plateau"]["radius"]
    grade_out = grade_in + arena["ramps"]["gradeStep"]
    # Painted lane = the manifest's ramp half-width incl. its quantization
    # shoulder — identical to is_on_ramp, so gameplay zones and painted
    # heights agree across the whole lane (no walkable-but-arrow-blocked seam).
    lane_half = arena["ramps"]["width"] / 2 + arena["ramps"]["shoulder"]
    vw = grid_w + 1
    for j in range(grid_h + 1):
        for i in range(vw):
            x = origin[0] + i * cell_size
            y = origin[1] + j * cell_size
            r = math.sqrt(x * x + y * y)
            idx = j * vw + i
            if grade_in < r <= grade_out and _within_ramp_angle(x, y, arena, lane_half):
                # Graded ramp landing: 0 → 1 → 2 climbs one level per cell.
                heights[idx] = RAMP_LANDING_LEVEL
            elif r <= plateau_r:
                heights[idx] = PLATEAU_LEVEL
            elif arena["rim"]["inner"] <= r <= arena["rim"]["outer"]:
                heights[idx] = RIM_LEVEL
            if (
                arena["moat"]["inner"] <= r <= arena["moat"]["outer"]
                and not is_on_ramp(x, y, arena)
            ):
                water[idx] = True
    hillocks = _paint_hillocks(heights, water, arena, origin, cell_size, grid_w, grid_h)
    return {
        "plateau": sum(1 for v in heights if v == PLATEAU_LEVEL),
        "rim": sum(1 for v in heights if v == RIM_LEVEL),
        "water": sum(1 for v in water if v),
        "hillocks": hillocks,
    }
