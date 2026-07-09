"""Deterministic dota-tree dressing for the mesh arena.

Pure geometry over arena.json — no datamodel import, so it unit-tests on any
machine (mirrors terrain.py / meshgen.py). Returns a list of placement dicts
``{"x", "y", "model", "yaw", "tag"}`` that genmap.py emits as ``ent_dota_tree``
CMapEntity nodes (real dota trees: collision, block fog-of-war, destructible).

Placement is fully deterministic — a spatial hash seeded by a fixed constant,
no ``random`` module — so mapgen output stays byte-for-byte reproducible.

Exclusions (every constant from arena.json):
  - shop keep-out: r < SHOP_CLEAR of the central shop
  - moat + banks: the belt starts OUTSIDE moat.outer, the plateau ring sits
    INSIDE moat.inner, so no tree ever lands in the moat ring
  - ramp lane corridors: a (width/2 + shoulder + rampLaneClearance) arc around
    each of the `count` evenly-spaced lane centerlines (0, 2pi/n, ...). That
    half-corridor (≈656u) is ≥ width+shoulder, so gate approaches stay clear
  - field mounts: the whole footprint of each of the 5 mounts (flat top +
    graded side, baseRadius + MOUNT_CLEAR) — no trunk on a tilted mount side
  - rim wall + beyond: the belt ends INSIDE rim.inner

Bands seeded:
  - field forest belt: moat.outer .. rim.inner (the main tree belt)
  - plateau-edge ring: a sparse ring just inside the plateau lip (high-ground
    cover), off the gate corridors
"""
import math

from mesh_heights import mount_centers

# Keep-out radius around the central shop (r < 600 of center per the map spec).
SHOP_CLEAR = 600.0

# Extra margin (units) past a mount's baseRadius kept clear of trees, so no
# trunk lands on a graded mount side or crowds the climb onto the perch. The
# whole mount footprint (flat top + walkable slope) is excluded — a tree on the
# tilted side would float/clip, and one on the narrow top blocks the perch.
MOUNT_CLEAR = 60.0

# Verified-shipping dota tree models (real pak01 assets):
#   tree_oak_00 — the engine's default temp-tree model (octarine TempTree) and
#     present in dota's precache.txt.
#   mango_tree  — also in dota's precache.txt; gives the belt visual variety.
# ent_dota_tree has no FGD default model, so an explicit path is required.
TREE_MODELS = (
    "models/props_tree/tree_oak_00.vmdl",
    "models/props_tree/mango_tree.vmdl",
)


def _hash(a, b):
    """Deterministic 32-bit spatial hash (murmur-style finalizer, pure
    arithmetic — no random-module state, so output is reproducible)."""
    h = ((int(a) * 73856093) ^ (int(b) * 19349663)) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 0x5BD1E995) & 0xFFFFFFFF
    h ^= h >> 15
    return h & 0xFFFFFFFF


def _lane_half(arena):
    """Half-width (in units, measured along the arc) of a cleared ramp lane
    corridor: the manifest lane half-width plus the hillock lane clearance —
    ≥ width+shoulder so trees never crowd a gate approach."""
    r = arena["ramps"]
    clr = arena.get("hillocks", {}).get("rampLaneClearance", 200)
    return r["width"] / 2 + r["shoulder"] + clr


def near_mount(x, y, arena):
    """True when (x, y) falls on a field mount's footprint (flat top + graded
    side) plus MOUNT_CLEAR margin — trees stay off mounts entirely."""
    m = arena.get("mounts")
    if not m:
        return False
    clr = m["baseRadius"] + MOUNT_CLEAR
    return any(math.hypot(x - cx, y - cy) < clr for cx, cy in mount_centers(arena))


def in_lane(x, y, arena, r):
    """True when (x, y) at radius r falls inside any ramp lane corridor."""
    if r <= 0:
        return True
    ang = math.atan2(y, x) % (2 * math.pi)
    n = arena["ramps"]["count"]
    seg = 2 * math.pi / n
    half = _lane_half(arena) / r  # half-width in radians at this radius
    for i in range(n):
        d = abs((ang - i * seg + math.pi) % (2 * math.pi) - math.pi)
        if d <= half:
            return True
    return False


def _ring_band(arena, r_in, r_out, spacing, rate, ring_step, seed, tag):
    """Scatter trees across concentric rings from r_in..r_out.

    Each ring carries angular slots ~`spacing` units apart; a per-slot hash
    keeps ~`rate` of them and applies deterministic sub-slot jitter so the belt
    reads organic, not gridded. Shop keep-out and lane corridors are filtered
    out here so callers get a ready-to-emit list.
    """
    out = []
    if r_out <= r_in:
        return out
    n_rings = max(1, int((r_out - r_in) / ring_step) + 1)
    for ri in range(n_rings):
        r0 = r_in if n_rings == 1 else r_in + (r_out - r_in) * ri / (n_rings - 1)
        slots = max(4, int(2 * math.pi * r0 / spacing))
        for si in range(slots):
            h = _hash(seed * 2654435761 ^ (tag * 40503), ri * 131071 + si)
            if (h & 0xFFFF) / 0xFFFF >= rate:
                continue
            ang = 2 * math.pi * si / slots
            # Deterministic jitter from spare hash bytes: ±0.3 slot in angle,
            # ±0.25 step in radius.
            jt = (((h >> 16) & 0xFF) / 255.0 - 0.5) * 0.6
            jr = (((h >> 24) & 0xFF) / 255.0 - 0.5) * 0.5
            ang += jt * (2 * math.pi / slots)
            r = r0 + jr * ring_step
            x = r * math.cos(ang)
            y = r * math.sin(ang)
            rr = math.hypot(x, y)
            if rr < SHOP_CLEAR:
                continue
            if in_lane(x, y, arena, rr):
                continue
            if near_mount(x, y, arena):
                continue
            out.append({
                "x": x,
                "y": y,
                "model": TREE_MODELS[h % len(TREE_MODELS)],
                "yaw": (h >> 8) % 360,
                "tag": tag,
            })
    return out


def _box_perimeter_band(arena, inset, spacing, seed, tag):
    """Scatter trees along the 4 edges of the rectangular play boundary
    (``arena["play"]``), ``inset`` units inside the box, walking each edge at
    ~``spacing`` intervals with the same deterministic hash jitter as
    ``_ring_band`` — a dense War3-style forest WALL that reads as a solid
    rectangular perimeter, not the old circular rim belt.

    Every candidate point is clamped back inside the box (jitter can only
    push a slot deeper in, never past the boundary) and still runs through
    the existing shop/ramp-lane/mount keep-outs, which are pure radius+angle
    checks with no cap — they apply unchanged out at the box edge.
    """
    play = arena.get("play")
    if not play:
        return []
    hw, hh = play["halfWidth"], play["halfHeight"]
    ex, ey = hw - inset, hh - inset

    def _edge_slots(edge_idx, length, place):
        out = []
        n = max(4, int(length / spacing))
        for i in range(n):
            h = _hash(seed * 2654435761 ^ (tag * 40503), edge_idx * 131071 + i)
            t = -length / 2 + length * i / max(1, n - 1)
            jt = (((h >> 16) & 0xFF) / 255.0 - 0.5) * spacing * 0.6
            jr = (((h >> 24) & 0xFF) / 255.0 - 0.5) * inset * 0.6
            x, y = place(t + jt, jr)
            x = max(-hw, min(hw, x))
            y = max(-hh, min(hh, y))
            r = math.hypot(x, y)
            if r < SHOP_CLEAR:
                continue
            if in_lane(x, y, arena, r):
                continue
            if near_mount(x, y, arena):
                continue
            out.append({
                "x": x,
                "y": y,
                "model": TREE_MODELS[h % len(TREE_MODELS)],
                "yaw": (h >> 8) % 360,
                "tag": tag,
            })
        return out

    out = []
    out += _edge_slots(0, 2 * ex, lambda t, jr: (t, ey + jr))    # top edge
    out += _edge_slots(1, 2 * ex, lambda t, jr: (t, -ey - jr))   # bottom edge
    out += _edge_slots(2, 2 * ey, lambda t, jr: (ex + jr, t))    # right edge
    out += _edge_slots(3, 2 * ey, lambda t, jr: (-ex - jr, t))   # left edge
    return out


def _corner_clusters(arena, inset, spacing, seed, tag):
    """Fill the 4 true-corner squares ``_box_perimeter_band`` leaves bare.

    Each edge band walks a single axis at the fixed ``inset`` offset from
    ONE wall (e.g. the top edge sweeps x across the full span but pins
    y = halfHeight - inset) — so the ``(halfWidth - inset, halfWidth] x
    (halfHeight - inset, halfHeight]`` square at each of the 4 corners (and
    its 3 mirrors) never gets a candidate point from either adjacent edge.
    Scatter a small deterministic grid inside each corner square, seeded the
    same way as ``_ring_band``/``_edge_slots``, so the rectangular forest
    wall reads as a closed perimeter, corners included (Finding 2, Phase 1
    Task 5.5).
    """
    play = arena.get("play")
    if not play:
        return []
    hw, hh = play["halfWidth"], play["halfHeight"]
    ex, ey = hw - inset, hh - inset
    n = max(2, int(inset / spacing) + 1)
    out = []
    for ci, (sx, sy) in enumerate(((1, 1), (1, -1), (-1, 1), (-1, -1))):
        for i in range(n):
            for j in range(n):
                h = _hash(seed * 2654435761 ^ (tag * 40503), ci * 131071 + i * 977 + j)
                if (h & 0xFFFF) / 0xFFFF >= 0.55:
                    continue
                bx = ex + (hw - ex) * (i + 0.5) / n
                by = ey + (hh - ey) * (j + 0.5) / n
                jt = (((h >> 16) & 0xFF) / 255.0 - 0.5) * spacing * 0.5
                mx = max(ex, min(hw, bx + jt))
                my = max(ey, min(hh, by + jt))
                x, y = sx * mx, sy * my
                r = math.hypot(x, y)
                if r < SHOP_CLEAR:
                    continue
                if in_lane(x, y, arena, r):
                    continue
                if near_mount(x, y, arena):
                    continue
                out.append({
                    "x": x,
                    "y": y,
                    "model": TREE_MODELS[h % len(TREE_MODELS)],
                    "yaw": (h >> 8) % 360,
                    "tag": tag,
                })
    return out


def place_trees(arena, seed=1337):
    """Return deterministic ent_dota_tree placements for the mesh arena.

    seed is a fixed constant (not wall-clock/random) — same arena.json in,
    same tree list out, every run.
    """
    trees = []
    # Field forest belt between the moat's outer bank and the rim wall. The
    # ±jitter is bounded so no tree crosses moat.outer or rim.inner.
    belt_in = arena["moat"]["outer"] + 120.0
    belt_out = arena["rim"]["inner"] - 120.0
    trees += _ring_band(
        arena, belt_in, belt_out,
        spacing=260.0, rate=0.72, ring_step=170.0, seed=seed, tag=0,
    )
    # Plateau-edge grove just inside the lip — high-ground cover. At this small
    # radius the five 656u lane corridors eat most of the circumference, so use
    # three dense rings to still land several trees in the narrow clear arcs.
    plat = arena["plateau"]["radius"]
    trees += _ring_band(
        arena, plat - 220.0, plat - 60.0,
        spacing=200.0, rate=0.8, ring_step=80.0, seed=seed + 7, tag=1,
    )
    # Rectangular perimeter belt hugging the War3 play-box boundary (2026-07-09
    # map-fidelity pass) — dense enough that the boundary reads as a solid
    # forest wall with no visible void beyond the field belt above.
    trees += _box_perimeter_band(
        arena, inset=250.0, spacing=220.0, seed=seed + 13, tag=2,
    )
    # Corner clusters (Finding 2, Phase 1 Task 5.5) — same inset as the edge
    # belt above, so the dense cluster grid picks up exactly where the edge
    # slots' single-axis walk leaves off, closing the 4 true-corner gaps.
    trees += _corner_clusters(
        arena, inset=250.0, spacing=90.0, seed=seed + 19, tag=3,
    )
    return trees
