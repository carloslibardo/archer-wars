# Data Model — Persistent Elemental Visual Identity (spec 004)

No persisted data. All state is derived per shot / per modifier lifetime.

## Element

`"fire" | "frost" | "lightning"` — already defined as `Element` in
`src/vscripts/lib/elementalBow.ts` (`ALL_ELEMENTS` order: fire, frost,
lightning). Spec 004 adds the pseudo-element `"fused"` ONLY in the visual
layer (projectile skin); it never enters proc logic.

## BowVisual (new, `lib/elementalVisuals.ts`)

| Field | Type | Notes |
|---|---|---|
| `itemName` | string | `item_phoenix_shortbow` / `item_jotnar_warbow` / `item_raiju_longbow` / `item_elemental_bow` |
| `element` | `Element \| "fused"` | phoenix→fire, jotnar→frost, raiju→lightning, elemental→fused |
| `projectile` | string (particle path) | research.md R3 primary set |
| `priority` | number | fused(0) > fire(1) > frost(2) > lightning(3) — lower wins |

**Validation rules** (unit-tested):
- Exactly 4 entries; item names must match the catalog names used by
  `arrowHitPipeline.ts` (`FindItemInInventory` keys) — a mismatch means the
  visual and the proc could disagree, which the spec forbids.
- All 4 projectile paths mutually distinct (SC-001 precondition).
- `arrowProjectileForItems(names)` returns the highest-priority carried bow's
  projectile, `undefined` when none carried (caller falls back to the
  ability's default particle).

## VictimFx (constants on the modifiers)

| Modifier | effectName (ABSORIGIN_FOLLOW) | statusEffectName |
|---|---|---|
| `modifier_burning_arrow` | huskar burning-spear debuff flames | — |
| `modifier_frost_arrow` (existing) | generic_slowed_cold | status_effect_frost |
| `modifier_lightning_arrow` | disruptor thunder-strike buff | — |

**Lifecycle**: particle attach/detach is engine-managed by the modifier
(`GetEffectName` contract) — creation on apply, removal on expiry/purge/death
(FR-011 by construction). Duration fields unchanged (FR-009).

## DenseWindow (new, `scripts/denseWindows.ts`)

| Field | Type | Notes |
|---|---|---|
| `label` | string | bow item name (dir name under `frames-dense/`) |
| `startSec` | number | `(shownWallclock − recordStartWallclock) − LEAD_S(1)` clamped ≥0 |
| `durSec` | number | `WINDOW_S = 8` (shot + 1.3s travel + proc FX dwell) |

**Inputs**: `RECORD START <yyyy-MM-dd HH:mm:ss>` line from
`aw-showcase-result.txt`; `MM/DD HH:mm:ss`-stamped `[SHOWCASE] ITEM SHOWN
item_*` lines from `console.log` (bow items only: the 4 bow internal names).
**Failure mode**: missing RECORD START or zero bow lines → empty window list
(pipeline warns + skips dense extraction; standard bundle unaffected).

## State transitions

Arrow visual (per shot, computed — no stored state):

```
inventory ∅ bows            → ability default particle
+ phoenix                   → fire projectile
+ jotnar (phoenix held)     → fire projectile (priority)
fuse → elemental only       → fused projectile
drop/sell all bows          → ability default (next shot)
death → respawn (bow kept)  → unchanged (recomputed per shot)
```

Victim status (per proc, engine modifier lifecycle):

```
proc lands → modifier applied → FX visible for duration → expiry/death → FX gone
two different elements       → two modifiers → both FX coexist
```
