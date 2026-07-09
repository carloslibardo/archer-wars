"""Deterministic dota-tree dressing for the mesh arena.

Pure geometry over arena.json — no datamodel import, so it unit-tests on any
machine (mirrors terrain.py / meshgen.py). Returns a list of placement dicts
``{"x", "y", "model", "yaw", "tag"}`` that genmap.py emits as ``ent_dota_tree``
CMapEntity nodes (real dota trees: collision, block fog-of-war, destructible).

Placement is fully deterministic — a spatial hash seeded by a fixed constant,
no ``random`` module — so mapgen output stays byte-for-byte reproducible.

Flattened interior (War3-fidelity 2026-07-09 Phase 3): the moat, ramp lane
corridors, and field mounts this module used to clear are gone outright —
``in_lane``/``near_mount`` are now permanent no-ops (kept so
``_ring_band``/``_box_perimeter_band``/``_corner_clusters`` don't need
call-site changes). The field forest belt (tag 0) keeps its previous numeric
bounds verbatim (a former moat.outer-derived literal, now hardcoded) — this
was a mechanical fix to keep the belt from crashing on the missing `moat`
key, NOT a density retune. The old plateau-edge ring (tag 1) has no flat-map
equivalent — there is no plateau lip left to hug — so it is removed outright,
same as P3-1 removed TS terrain concepts with no flat analog.

Densified perimeter (Phase 3 Task P3-3, Carlos: "denser tree wall... should
read as a SOLID, unbroken War3 wall, not scattered dots with gaps"): the
rectangular perimeter belt (tag 2) now stacks 3 rows at increasing insets
(150/320/490u, each 160u-spaced — up from a single 220u-spaced row) and the
corner clusters (tag 3) use a tighter 100u grid at a 0.75 keep-rate (up from
90u/0.55) at the same 490u inset as the deepest perimeter row, so there is no
treeless notch between the two. The field forest belt (tag 0) and its radial
bounds are untouched — only the box-hugging bands got denser, per Carlos's
"keep the center clear" instruction.

Exclusions still honored (constants from arena.json):
  - shop keep-out: r < SHOP_CLEAR of the central shop
  - rim wall + beyond: the belt ends INSIDE rim.inner

Bands seeded:
  - field forest belt (tag 0): a fixed radial band between the old moat and
    the rim (bounds preserved verbatim, see above)
  - rectangular perimeter belt (tag 2) + corner clusters (tag 3): the main
    War3 forest-wall dressing, hugging arena["play"]'s box — densified by
    Task P3-3 (see above); the interior field stays open for combat.
"""
import math

# Keep-out radius around the central shop (r < 600 of center per the map spec).
SHOP_CLEAR = 600.0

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


def near_mount(x, y, arena):
    """Field mounts are gone (Phase 3 flatten) — permanent no-op, kept so
    callers (`_ring_band`/`_box_perimeter_band`/`_corner_clusters`) don't
    need call-site changes."""
    return False


def in_lane(x, y, arena, r):
    """Ramp lane corridors are gone (Phase 3 flatten) — permanent no-op, kept
    so callers don't need call-site changes."""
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


def _corner_clusters(arena, inset, spacing, seed, tag, rate=0.55):
    """Fill the 4 true-corner squares ``_box_perimeter_band`` leaves bare.

    Each edge band walks a single axis at the fixed ``inset`` offset from
    ONE wall (e.g. the top edge sweeps x across the full span but pins
    y = halfHeight - inset) — so the ``(halfWidth - inset, halfWidth] x
    (halfHeight - inset, halfHeight]`` square at each of the 4 corners (and
    its 3 mirrors) never gets a candidate point from either adjacent edge.
    Scatter a small deterministic grid inside each corner square, seeded the
    same way as ``_ring_band``/``_edge_slots``, so the rectangular forest
    wall reads as a closed perimeter, corners included (Finding 2, Phase 1
    Task 5.5). ``rate`` is the per-slot keep probability (higher = denser
    thicket; Task P3-3 raises the default caller's rate above the original
    0.55 so the corners read as filled, not dotted).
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
                if (h & 0xFFFF) / 0xFFFF >= rate:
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
    # Field forest belt — bounds preserved verbatim from the pre-flatten
    # moat.outer(3000)+120 .. rim.inner(4300)-120 literals (Phase 3 flatten:
    # the moat is gone, so these are now hardcoded rather than derived from
    # arena["moat"] — a mechanical fix, NOT a density retune; that's Task
    # P3-3). The ±jitter is bounded so no tree crosses either edge.
    belt_in = 3120.0
    belt_out = arena["rim"]["inner"] - 120.0
    trees += _ring_band(
        arena, belt_in, belt_out,
        spacing=260.0, rate=0.72, ring_step=170.0, seed=seed, tag=0,
    )
    # NOTE (Phase 3 flatten): the old plateau-edge grove (tag 1, high-ground
    # cover just inside the plateau lip) is removed outright — there is no
    # plateau left to hug. No flat-map replacement is substituted here; that
    # is a Task P3-3 dressing decision, not this flatten.
    # Rectangular perimeter belt hugging the War3 play-box boundary (2026-07-09
    # map-fidelity pass; densified Phase 3 Task P3-3 — Carlos: "denser tree
    # wall... should read as a SOLID, unbroken War3 wall, not scattered dots
    # with gaps"). The pre-P3-3 belt was a single 220u-spaced row at inset
    # 250 (144 trees on this arena.json) — a thin line with visible gaps.
    # Stack 4 rows at increasing insets, each tighter-spaced (150u vs the old
    # 220u), so the wall has real depth: a shallow row right at the boundary
    # plus 3 rows behind it, staggered by seed so they don't line up into
    # visible lanes.
    PERIMETER_ROW_INSETS = (150.0, 320.0, 490.0)
    for row_i, inset in enumerate(PERIMETER_ROW_INSETS):
        trees += _box_perimeter_band(
            arena, inset=inset, spacing=160.0, seed=seed + 13 + row_i, tag=2,
        )
    # Corner clusters (Finding 2, Phase 1 Task 5.5) — widened to the deepest
    # perimeter row's inset above (so the corner grid picks up exactly where
    # the deepest edge row's single-axis walk leaves off, closing the 4
    # true-corner gaps with no thin spot) and densified (tighter 100u spacing,
    # higher 0.75 keep-rate vs the old 90u/0.55) to match the denser edge rows.
    trees += _corner_clusters(
        arena, inset=PERIMETER_ROW_INSETS[-1], spacing=100.0, seed=seed + 19, tag=3,
        rate=0.75,
    )
    return trees
