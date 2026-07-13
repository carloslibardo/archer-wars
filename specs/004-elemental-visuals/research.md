# Research — Persistent Elemental Visual Identity (spec 004)

**Date**: 2026-07-12 · **Input**: spec.md · code read on branch `004-elemental-visuals` (main `feaa7f4`)

## R1 — How do arrows get their visual today? (projectile override route)

**Decision**: Skin the ARROW ABILITIES' projectile `EffectName` per shot from the
caster's inventory — do NOT use `SetRangedProjectileName`.

**Rationale**: In Archer Wars, "arrows" are NOT basic attacks. All damaging
arrows are `ProjectileManager.CreateLinearProjectile` calls inside the four
arrow abilities, each with a hardcoded `EffectName`:

| Ability | File:line | Current particle |
|---|---|---|
| `archer_arrow` (Q) | `src/vscripts/abilities/archer_arrow.ts:28` | windrunner powershot |
| `archer_spread_shot` | `abilities/archer_spread_shot.ts:50` | windrunner powershot |
| `archer_sniper_shot` | `abilities/archer_sniper_shot.ts:40` | mirana spell arrow |
| `archer_explosive_arrow` | `abilities/archer_explosive_arrow.ts:36` | mirana spell arrow |

`SetRangedProjectileName` only affects basic attacks, which are irrelevant
here (heroes fight with abilities). Computing the particle at `OnSpellStart`
from `caster.FindItemInInventory(...)` gives us for free everything the spec
demands: persistence across respawn (recomputed every shot from inventory),
instant revert on drop/sell (next shot recomputes), fused-over-single
precedence (pure function), zero engine-lifecycle risk. The mapping is a pure
`lib/` function — vitest-testable without the engine.

**Alternatives considered**: (a) `SetRangedProjectileName` on inventory change
— wrong layer (basic attacks) + needs respawn re-apply + drop hooks; rejected.
(b) Modifier-based projectile override — engine modifier
`MODIFIER_PROPERTY_PROJECTILE_NAME` also basic-attack-only; rejected.

**Precedence when multiple bows carried** (FR-002, edge case): fused
`item_elemental_bow` > `item_phoenix_shortbow` > `item_jotnar_warbow` >
`item_raiju_longbow` (fixed documented order = fire > frost > lightning,
matching `ALL_ELEMENTS` order in `lib/elementalBow.ts`). Deterministic, no
flicker. Backpack semantics: `FindItemInInventory` — identical lookup the proc
path uses (`lib/arrowHitPipeline.ts`), so visual and proc can never disagree
(spec assumption honored by construction).

## R2 — Where do victim status visuals attach?

**Decision**: Add `GetEffectName` / `GetEffectAttachType` (and, where it
reads well, `GetStatusEffectName`) to the existing Lua-modifier classes.
Frost already does exactly this — `modifier_frost_arrow.ts:25-35` ships
`generic_slowed_cold` + `status_effect_frost` (added after the 2026-07-08
"never triggers a cold effect" complaint). Fire and lightning have NOTHING —
that is why the spec-003 dense frames showed only generic red damage flashes.

**Rationale**: The modifiers already carry the exact lifecycle the spec wants
(applied on proc, duration = DoT/slow window, auto-removed on expiry/death —
FR-011 free: `GetEffectName` particles are engine-managed with the modifier).
Zero gameplay surface touched (FR-009): `DeclareFunctions`/damage ticks
untouched; qgate checks only assert `HasModifier` + damage signatures.

**Per-element choices** (stock assets, high contrast against the green map):

| Element | Modifier | Body effect (`GetEffectName`, ABSORIGIN_FOLLOW) | Status effect (`GetStatusEffectName`) |
|---|---|---|---|
| fire | `modifier_burning_arrow` | `particles/units/heroes/hero_huskar/huskar_burning_spear_debuff.vpcf` (licking flames, the canonical "on fire" tell) | — (flames suffice; no stock fire skin) |
| frost | `modifier_frost_arrow` | KEEP `particles/generic_gameplay/generic_slowed_cold.vpcf` | KEEP `particles/status_fx/status_effect_frost.vpcf` (icy body tint = "frozen") |
| lightning | `modifier_lightning_arrow` | `particles/units/heroes/hero_disruptor/disruptor_thunder_strike_buff.vpcf` (repeating overhead strikes — reads at any zoom) | — |

Frost is verify-only: it may already pass FR-005 on camera; run 1 frames
arbitrate whether to strengthen.

## R3 — Projectile particles per element (linear-projectile-compatible)

**Decision + fallbacks** (frame review on the VM arbitrates; run 1 tests the
primary set, swap to fallback on any that renders wrong/invisible as a linear
projectile):

| Element | Primary | Fallback |
|---|---|---|
| fire | `particles/units/heroes/hero_lina/lina_spell_dragon_slave.vpcf` (fire wave, unmistakable) | `particles/units/heroes/hero_clinkz/clinkz_searing_arrow.vpcf` |
| frost | `particles/units/heroes/hero_drow/drow_frost_arrow.vpcf` (blue-white frost arrow) | `particles/units/heroes/hero_winter_wyvern/wyvern_arctic_burn_attack.vpcf` |
| lightning | `particles/units/heroes/hero_zuus/zuus_base_attack.vpcf` (violet-white bolt) | `particles/units/heroes/hero_razor/razor_base_attack.vpcf` |
| fused | `particles/units/heroes/hero_skywrath_mage/skywrath_mage_arcane_bolt.vpcf` (large violet orb — distinct from all three) | `particles/units/heroes/hero_obsidian_destroyer/obsidian_destroyer_base_attack.vpcf` |

**Rationale**: This repo already proves cross-type particle reuse works for
linear projectiles — `mirana_spell_arrow.vpcf` (a tracking-arrow particle)
renders correctly in `archer_sniper_shot`/`archer_explosive_arrow`, and
`pudge_meathook.vpcf` drives the grapples. Sound stays per-ability
(unchanged); only the visual swaps. `generic_hidden`-safe: no KV edits needed
— `EffectName` is TS-side.

## R4 — Dense proc-window frames, automated (FR-012)

**Decision**: Two-part, all local post-processing in `vm.sh` after the pull:
1. `vm-showcase.ps1` writes one extra line into `aw-showcase-result.txt` at
   the moment ffmpeg starts: `RECORD START <yyyy-MM-dd HH:mm:ss>` (VM local
   wallclock — the same clock `console.log` lines carry).
2. New pure helper `scripts/denseWindows.ts`: takes (`RECORD START` wallclock,
   console.log lines) → returns `[{label, startSec, durSec}]` — one window per
   `[SHOWCASE] ITEM SHOWN item_*bow*` line, `start = (shownWallclock −
   recordStart) − 1s`, `dur = 8s` (covers shot → travel (1.3s) → proc FX).
   Unit-tested (wallclock parse, clamping, missing-marker fallback to none).
   `scripts/extract-frames.sh` gains a second mode: `extract-frames.sh <mp4>
   --window <start> <dur> <outdir>` → `fps=15` extraction into
   `frames-dense/<label>/`.
3. `vm.sh` showcase target: after the standard extraction, runs the helper +
   one `--window` call per bow window.

**Rationale**: Wallclock anchoring beats fixed offsets (dwell timings shift as
the catalog grows) and beats mp4 `creation_time` metadata (gdigrab stamps are
unreliable). All parsing is offline/local — zero change to the in-game run,
zero new failure modes for the recording itself. Fallback: if `RECORD START`
is missing (old result file), dense extraction is skipped with a warning —
the standard pipeline is untouched (SC-006 still yields the base bundle).

**Alternatives considered**: whole-video 15 fps (≈7000 frames — wasteful,
review burden); ffprobe creation_time (unreliable under gdigrab); in-game
timers printed as video offsets (couples game code to recorder state).

## R5 — Showcase staging for the four bow windows (FR-013)

**Decision**: No staging change needed. Spec 003's item pass already parks
carrier + victim on `SHOWCASE_DUEL_PAD`, fires one arrow per bow step, and
force-procs (`forceShowcaseProc`, `lib/arrowHitPipeline.ts:12`). The fused
step already forces the ALL-elements proc, so the fused window shows all three
status FX at once (US3 evidence: per-element FX identifiable). The only item-
pass edit: NONE to order/steps; the dense windows come entirely from the log.

**Risk noted for run 1**: `keepInventory` chain means during jötnar's step the
carrier ALSO holds phoenix — precedence says the projectile shows FIRE during
the jötnar window. Frame review must grade the jötnar window's PROJECTILE by
the frost STATUS landing (procs force-fire per bow step regardless) and grade
frost's PROJECTILE from... the same fire-skinned arrow. **Resolution**: grade
projectile-per-bow in the SINGLE-bow windows only for phoenix; for jötnar and
raiju the projectile check uses the precedence contract instead (fire wins
while phoenix is held) — OR the item pass drops `keepInventory` for the visual
grading and relies on the icon-accumulation evidence already banked in spec
003. **Chosen**: keep the fuse chain (spec 003's banked evidence must stay
reproducible); ADD three preliminary single-bow steps? NO — instead the
showcase item pass gets one tiny edit: the three single-bow steps are
reordered to run ONCE each WITHOUT keepInventory (clean solo window, projectile
+ status graded), followed by the existing keepInventory fuse chain (icons +
fuse + burst gem). Net: +3 item steps (23 steps over 20 distinct items),
~10s longer video. This keeps both evidence sets honest.
**Implementation correction (2026-07-12)**: verdict + parse-coverage count
DISTINCT item names, so the solo duplicates are transparent — `ITEM_TOTAL`
stays 20 (regression test locks duplicate-tolerant counting). Chain phoenix
drops `keepInventory` to clear the solo leftovers; accumulation is carried by
jotnar/raiju/merge/burst.

## Summary of code-touch surface

| File | Change |
|---|---|
| `src/vscripts/lib/elementalVisuals.ts` (NEW) | pure map: element→projectile particle, bow item→element, `arrowProjectileFor(ownedItems: string[]) → string \| undefined`, precedence fused>fire>frost>lightning; victim-FX constants |
| `src/vscripts/abilities/archer_{arrow,spread_shot,sniper_shot,explosive_arrow}.ts` | `EffectName:` ← `arrowProjectileFor(...) ?? <current default>` |
| `src/vscripts/modifiers/modifier_burning_arrow.ts` | + `GetEffectName`/`GetEffectAttachType` (huskar flames) |
| `src/vscripts/modifiers/modifier_lightning_arrow.ts` | + `GetEffectName`/`GetEffectAttachType` (disruptor strikes) |
| `src/vscripts/lib/showcaseLabels.ts` | +3 solo bow steps pre-chain (23 steps / 20 distinct) |
| `scripts/showcaseVerdict.ts` | comment only — distinct-name counting keeps `ITEM_TOTAL=20`; +regression test |
| `scripts/denseWindows.ts` (NEW) + tests | wallclock→window computation |
| `scripts/extract-frames.sh` | `--window` mode (fps=15) |
| `scripts/vm.sh` | dense-extraction calls post-pull |
| `scripts/vm-showcase.ps1` | `RECORD START` line in result file |

qgate untouched (FR-009): no `systems/qualityGate/**`, no damage/duration/proc
values, no KV files.
