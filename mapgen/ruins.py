"""Deterministic dota-prop dressing for LoS-cover ruins (War3-fidelity
2026-07-09, Phase 2 — ruins block arrows AND vision, decision 3).

Unlike trees.py, this module does NOT invent coordinates: the ruin CENTERS
and blocker RADII are computed once by arenaManifest.ts (`computeRuins`) and
exported into arena.json's ``ruins`` list by scripts/export-arena.ts — the
single coordinate source both the runtime gameplay blocker
(arenaManifest.ruinBlockImpact) and this module's compiled-map props read.
place_ruins only attaches a deterministic STOCK model + yaw per entry (same
`_hash` finalizer style as trees.py, seeded so the choice never drifts run to
run — no `random` module, no wall-clock).

genmap.py emits each entry as an ``ent_dota_tree`` CMapEntity — the SAME
entity class trees.py already relies on for real collision + fog-of-war
blocking + destructibility (proven end-to-end on the VM 2026-07-05); only the
`model` attribute changes, mirroring how make_tree() takes an explicit model
because ent_dota_tree has no FGD default. This reuses the codebase's one
proven vision-blocking mechanism instead of inventing a second one.
"""
import math

# Keep-out radius around a shop (mirrors trees.py's SHOP_CLEAR exactly — same
# constant, same meaning: r < SHOP_CLEAR of a shop point is off-limits).
SHOP_CLEAR = 600.0

# STOCK Dota 2 structure props (shipped in game/dota/pak01_dir.vpk — no custom
# content) — picked for a "ruins/rubble" read rather than trees.py's forest
# models. VERIFIED present in the retail vpk 2026-07-09 (the earlier guessed
# paths wall_short_ruins001/rock_ruins_medium001 did NOT exist and logged
# ERROR_FILEOPEN in the qgate console — these replace them, confirmed via a
# VPK directory scan of pak01_dir.vpk). Mix of rubble piles, broken walls, and
# a broken column for organic cover variety.
RUIN_MODELS = (
    "models/props_structures/bad_barracks_stones001.vmdl",
    "models/props_structures/bad_barracks_stones003.vmdl",
    "models/props_structures/bad_barracks_stones005.vmdl",
    "models/props_structures/bad_buildingwall002.vmdl",
    "models/props_structures/bad_buildingwall004.vmdl",
    "models/props_structures/bad_column001_broken001.vmdl",
)


def _hash(a, b):
    """Deterministic 32-bit spatial hash (murmur-style finalizer, pure
    arithmetic — no random-module state), copied verbatim from trees.py so
    model/yaw selection follows the same reproducible pattern."""
    h = ((int(a) * 73856093) ^ (int(b) * 19349663)) & 0xFFFFFFFF
    h ^= h >> 13
    h = (h * 0x5BD1E995) & 0xFFFFFFFF
    h ^= h >> 15
    return h & 0xFFFFFFFF


def place_ruins(arena, seed=4242):
    """Return deterministic ent_dota_tree-class placements for every ruin in
    ``arena["ruins"]``. Coordinates/radius are read straight through (single
    source); only `model`/`yaw` are derived here, from a fixed-seed hash over
    each ruin's own position so the choice is index-stable and reproducible.
    """
    out = []
    for i, r in enumerate(arena.get("ruins", [])):
        h = _hash(seed * 2654435761 ^ i, int(r["x"]) * 40503 ^ int(r["y"]))
        out.append({
            "x": r["x"],
            "y": r["y"],
            "radius": r["radius"],
            "model": RUIN_MODELS[h % len(RUIN_MODELS)],
            "yaw": (h >> 8) % 360,
        })
    return out
