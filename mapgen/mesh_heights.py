"""Continuous height profile for the MESH-terrain arena.

Unlike terrain.py (tile levels), this returns real z per (x, y) — slopes are
possible because GridNav is rasterized from mesh collision, not tile pieces.
Angles matter: the engine walks slopes up to ~45 deg and blocks steeper ones,
so every band is designed on the right side of that line:

  plateau top   r <= topFlatEnd     z = plateau.z   raised high ground (fog!)
  cliff drop    topFlatEnd..cliffDropEnd off-ramp   384 -> 128  (~53 deg, BLOCKS)
  ramp slope    radius..rampEnd on-ramp             384 -> 128  (~34 deg, WALKS)
  inner field   ..moat.inner        field.z
  moat banks    inner..bankInEnd / bankOutStart..outer  128 <-> 40 (~30 deg, WALKS)
  moat bed      bankInEnd..bankOutStart  bedZ  (under the waterZ=96 water plane
                                        quad — render-only, terrain occludes it
                                        everywhere the ground is above 96)
  bridge        moat span on-ramp   field.z  (dry fast lane vs slow wet ditch)
  outer field   outer..rim.inner    field.z, EXCEPT the 5 field mounts:
  field mount   d<=topRadius        mounts.z (flat perch)
                topRadius..baseRadius  384 -> 128 (~39 deg, WALKS — climbable side)
  rim wall      box_edge_inset in (-W, 0)  128 -> 600 (~67 deg, BLOCKS — box
                edge of arena["play"], NOT a circle — War3-fidelity 2026-07-09)
  beyond        box_edge_inset <= -W       rim.z

All band constants come from arena.json, exported from arenaManifest.ts —
the manifest is the single source of truth; heightAt there mirrors this
function band-for-band so gameplay zones and compiled geometry agree.
"""
import math


def _lerp(a, b, t):
    return a + (b - a) * max(0.0, min(1.0, t))


def box_edge_inset(x, y, arena):
    """Signed distance to the nearest play-box wall — mirror of
    arenaManifest.ts boxEdgeInset. Positive/zero inside arena["play"]'s
    rectangle, negative outside; magnitude is the distance to whichever wall
    (x or y) is closer. The two implementations must stay identical."""
    play = arena["play"]
    cx, cy = arena["center"]
    dx = play["halfWidth"] - abs(x - cx)
    dy = play["halfHeight"] - abs(y - cy)
    return min(dx, dy)


def mount_centers(arena):
    """Flat-top centers of the field mounts — mirror of arenaManifest.ts
    mountCenters(): one per ramp segment at angle seg*i + angleOffsetDeg, at
    radius ringRadius from center. Offset keeps every mount off the ramp lanes
    and the spawn points."""
    m = arena["mounts"]
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    offset = math.radians(m["angleOffsetDeg"])
    cx, cy = arena["center"]
    return [
        (cx + m["ringRadius"] * math.cos(seg * i + offset),
         cy + m["ringRadius"] * math.sin(seg * i + offset))
        for i in range(n)
    ]


def mount_height_at(x, y, arena):
    """Mount surface height at (x, y), or None when off every mount — mirror of
    arenaManifest.ts mountHeightAt(). Flat top within topRadius, then a straight
    walkable grade z -> field.z out to baseRadius (< 45 deg by design)."""
    m = arena["mounts"]
    top_r, base_r, z = m["topRadius"], m["baseRadius"], m["z"]
    field = arena["field"]["z"]
    for cx, cy in mount_centers(arena):
        d = math.sqrt((x - cx) ** 2 + (y - cy) ** 2)
        if d <= top_r:
            return z
        if d < base_r:
            return _lerp(z, field, (d - top_r) / (base_r - top_r))
    return None


def _on_ramp_angle(x, y, arena, r):
    if r <= 0:
        return True
    half_w = arena["ramps"]["width"] / 2 + arena["ramps"]["shoulder"]
    half = half_w / r
    ang = math.atan2(y, x) % (2 * math.pi)
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    for i in range(n):
        d = abs((ang - i * seg + math.pi) % (2 * math.pi) - math.pi)
        if d <= half:
            return True
    return False


def height_at(x, y, arena):
    p, m, rim = arena["plateau"], arena["moat"], arena["rim"]
    top, field, bed, rim_top = p["z"], arena["field"]["z"], m["bedZ"], rim["z"]
    r = math.sqrt(x * x + y * y)
    on_ramp = _on_ramp_angle(x, y, arena, r)

    if r <= p["radius"]:
        return top
    if r <= p["rampEnd"] and on_ramp:
        # walkable gate: single straight grade from plateau lip to field
        return _lerp(top, field, (r - p["radius"]) / (p["rampEnd"] - p["radius"]))
    if r <= p["topFlatEnd"]:
        return top
    if r <= p["cliffDropEnd"]:
        return _lerp(top, field, (r - p["topFlatEnd"]) / (p["cliffDropEnd"] - p["topFlatEnd"]))
    if r < m["inner"]:
        return field
    if r <= m["outer"]:
        if on_ramp:
            return field  # dry bridge across the moat
        if r <= m["bankInEnd"]:
            return _lerp(field, bed, (r - m["inner"]) / (m["bankInEnd"] - m["inner"]))
        if r < m["bankOutStart"]:
            return bed
        return _lerp(bed, field, (r - m["bankOutStart"]) / (m["outer"] - m["bankOutStart"]))
    # Rectangular play-box wall (War3-fidelity 2026-07-09): keyed off the box
    # edge, not radius, so a diagonal point (e.g. a box corner) that is still
    # well inside arena["play"] stays flat field rather than the old radial
    # rim.z perch. Mount check runs unconditionally — its footprint never
    # reaches the box edge.
    mh = mount_height_at(x, y, arena)
    if mh is not None:
        return mh
    inset = box_edge_inset(x, y, arena)
    if inset >= 0:
        return field
    wall_width = rim["outer"] - rim["inner"]
    if inset > -wall_width:
        return _lerp(field, rim_top, -inset / wall_width)
    return rim_top


def make_height_fn(arena):
    return lambda x, y: height_at(x, y, arena)
