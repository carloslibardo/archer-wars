"""Continuous height profile for the MESH-terrain arena.

Unlike terrain.py (tile levels), this returns real z per (x, y) — slopes are
possible because GridNav is rasterized from mesh collision, not tile pieces.

Flattened interior (War3-fidelity 2026-07-09 Phase 3): the moat/river,
central plateau, field mounts, and ramps are gone. The whole play box
(arena["play"]) is a flat clearing at field.z; only the box rim wall grades
up outside it:

  inside the box   box_edge_inset >= 0        z = field.z
  rim wall band    -wall_width < inset < 0    field.z -> rim.z (graded,
                                               ~67 deg by design — BLOCKS)
  beyond           inset <= -wall_width        z = rim.z

All band constants come from arena.json, exported from arenaManifest.ts —
the manifest is the single source of truth; heightAt there mirrors this
function band-for-band so gameplay zones and compiled geometry agree.
"""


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


def height_at(x, y, arena):
    """Flat field everywhere inside the play box, graded up to the rim wall
    outside it, flat rim top beyond that — mirror of arenaManifest.ts
    heightAt (Phase 3 flatten)."""
    field, rim = arena["field"]["z"], arena["rim"]
    inset = box_edge_inset(x, y, arena)
    if inset >= 0:
        return field
    wall_width = rim["outer"] - rim["inner"]
    if inset > -wall_width:
        return _lerp(field, rim["z"], -inset / wall_width)
    return rim["z"]


def make_height_fn(arena):
    return lambda x, y: height_at(x, y, arena)
