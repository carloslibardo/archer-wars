"""Continuous height profile for the MESH-terrain arena (spike profile).

Unlike terrain.py (tile levels), this returns real z per (x, y) — slopes are
now possible because GridNav is rasterized from mesh collision, not tile
pieces. Angles matter: the engine walks slopes up to ~45 deg and blocks
steeper ones, so every band is designed on the right side of that line:

  plateau top   r <= 1464          z = TOP (384)   raised high ground (fog!)
  cliff drop    1464..1656 off-ramp  384 -> 128 over 192u  (~53 deg, BLOCKS)
  ramp slope    1400..1784 on-ramp   384 -> 128 over 384u  (~34 deg, WALKS)
  inner field   ..1900              128
  moat banks    1900..2050 / 2350..2500  128 <-> 40  (~30 deg, WALKS — wadeable)
  moat bed      2050..2350          40   (under WATER_Z=96 water plane quad —
                                        render-only, terrain occludes it
                                        everywhere the ground is above 96)
  bridge        moat span on-ramp   128  (dry fast lane vs slow wet ditch)
  outer field   2500..3200          128
  rim wall      3200..3400          128 -> 600 (~67 deg, BLOCKS — arena edge)
  beyond        600

Constants are spike-local; once the in-engine probe proves the walk/block
split, arenaManifest.ts becomes the single source of truth again (heightAt
mirrors this profile and exports via arena.json).
"""
import math

TOP = 384.0
FIELD = 128.0
BED = 40.0
RIM_TOP = 600.0
WATER_Z = 96.0              # waterline: above bed (40), below field/bridge (128)

PLATEAU_EDGE = 1400.0
TOP_FLAT_END = 1464.0       # off-ramp: flat top overhangs 64u past the edge
CLIFF_DROP_END = 1656.0     # 384->128 over 192u = ~53 deg -> nav blocks
RAMP_END = 1784.0           # on-ramp: 384->128 over 384u = ~34 deg -> walks
MOAT_IN = 1900.0
BANK_IN_END = 2050.0        # 128->40 over 150u = ~30 deg -> walks (wade in)
BANK_OUT_START = 2350.0
MOAT_OUT = 2500.0
RIM_IN = 3200.0
RIM_WALL_END = 3400.0       # 128->600 over 200u = ~67 deg -> nav blocks


def _lerp(a, b, t):
    return a + (b - a) * max(0.0, min(1.0, t))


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
    r = math.sqrt(x * x + y * y)
    on_ramp = _on_ramp_angle(x, y, arena, r)

    if r <= PLATEAU_EDGE:
        return TOP
    if r <= RAMP_END and on_ramp:
        # walkable gate: single straight grade from plateau lip to field
        return _lerp(TOP, FIELD, (r - PLATEAU_EDGE) / (RAMP_END - PLATEAU_EDGE))
    if r <= TOP_FLAT_END:
        return TOP
    if r <= CLIFF_DROP_END:
        return _lerp(TOP, FIELD, (r - TOP_FLAT_END) / (CLIFF_DROP_END - TOP_FLAT_END))
    if r < MOAT_IN:
        return FIELD
    if r <= MOAT_OUT:
        if on_ramp:
            return FIELD  # dry bridge across the moat
        if r <= BANK_IN_END:
            return _lerp(FIELD, BED, (r - MOAT_IN) / (BANK_IN_END - MOAT_IN))
        if r < BANK_OUT_START:
            return BED
        return _lerp(BED, FIELD, (r - BANK_OUT_START) / (MOAT_OUT - BANK_OUT_START))
    if r < RIM_IN:
        return FIELD
    if r <= RIM_WALL_END:
        return _lerp(FIELD, RIM_TOP, (r - RIM_IN) / (RIM_WALL_END - RIM_IN))
    return RIM_TOP


def make_height_fn(arena):
    return lambda x, y: height_at(x, y, arena)
