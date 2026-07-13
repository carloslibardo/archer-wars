# Implementation Plan: Persistent Elemental Visual Identity

**Branch**: `004-elemental-visuals` | **Date**: 2026-07-12 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `/specs/004-elemental-visuals/spec.md`

## Summary

Elemental bows visibly change the hero: every arrow the carrier fires renders
that bow's element (fire/frost/lightning; fused = distinct violet bolt), and
landed procs render body-level status FX on the victim (flames / frozen /
sparks). Technical approach (research.md R1-R5): the arrow visual is a pure
per-shot function of inventory injected into the four arrow abilities' linear-
projectile `EffectName` (NOT `SetRangedProjectileName` — arrows here are
abilities, not attacks), and the victim FX ride the existing proc modifiers
via `GetEffectName`/`GetStatusEffectName` (frost already does; fire/lightning
gain it). Evidence: the spec 003 showcase harness, extended with three solo
bow steps (clean per-bow windows) and automatic 15 fps dense-frame extraction
of each bow's proc window anchored on a new `RECORD START` wallclock marker.

## Technical Context

**Language/Version**: TypeScript 5.x → Lua via TypeScriptToLua (`npx tstl --project src/vscripts/tsconfig.json`)
**Primary Dependencies**: Dota 2 Workshop Tools (Source 2), `ProjectileManager`/`ParticleManager` APIs, existing spec-003 showcase harness (`systems/itemShowcase.ts`, `scripts/vm.sh`, `scripts/extract-frames.sh`, `scripts/showcaseVerdict.ts`)
**Storage**: N/A (no persistence; visuals derived from live inventory per shot)
**Testing**: vitest (pure mapping/precedence/window logic), tstl+tsc gates, frame-review acceptance on GCP VM per spec 003
**Target Platform**: Dota 2 custom game (tools-mode VM recording + normal play)
**Project Type**: game vscripts + local pipeline scripts
**Performance Goals**: zero measurable gameplay cost (one array lookup per arrow cast; particles engine-managed)
**Constraints**: cosmetic only — qgate must stay 94/0 with zero effect-check edits (FR-009); stock particle assets only; visuals live in normal play, not behind the showcase convar (FR-010)
**Scale/Scope**: 1 new lib module, 4 ability call-site edits, 2 modifier edits, +3 showcase steps, 1 new script helper + 2 script edits; ~12 new unit tests

## Constitution Check

No constitution file in this repo (`.specify/memory/` absent). House rules from
CLAUDE.md/memory applied as gates instead:

- **No local game runs** — engine verification only via `vm.sh` on the GCP VM; local work limited to tstl/tsc/vitest. PASS (plan does exactly this).
- **Frame-review acceptance** (spec 003 precedent) — no visual claim ships log-only. PASS (US4 + dense windows are the gate).
- **qgate 94/0 by construction** — no `systems/qualityGate/**`, KV values, damage/durations touched. PASS (research.md summary table).
- **TDD for pure logic** — mapping/precedence/dense-window helpers get failing tests first. PASS (tasks phase enforces).

## Project Structure

### Documentation (this feature)

```text
specs/004-elemental-visuals/
├── spec.md
├── plan.md              # This file
├── research.md          # Phase 0 (R1-R5)
├── data-model.md        # Phase 1
├── quickstart.md        # Phase 1
├── contracts/
│   └── visuals-and-markers.md
├── checklists/requirements.md
└── tasks.md             # Phase 2 (/speckit.tasks)
```

### Source Code (repository root)

```text
src/vscripts/
├── lib/
│   ├── elementalVisuals.ts        # NEW — pure element/bow→visual mapping + precedence
│   ├── showcaseLabels.ts          # EDIT — +3 solo bow steps, ITEM_TOTAL 20→23
│   └── __tests__/
│       ├── elementalVisuals.test.ts   # NEW
│       └── showcaseLabels.test.ts     # EDIT — totals/order assertions
├── abilities/
│   ├── archer_arrow.ts            # EDIT — EffectName ← arrowProjectileFor(caster)
│   ├── archer_spread_shot.ts      # EDIT — same
│   ├── archer_sniper_shot.ts      # EDIT — same
│   └── archer_explosive_arrow.ts  # EDIT — same
└── modifiers/
    ├── modifier_burning_arrow.ts  # EDIT — +GetEffectName/GetEffectAttachType (flames)
    └── modifier_lightning_arrow.ts# EDIT — +GetEffectName/GetEffectAttachType (sparks)

scripts/
├── denseWindows.ts                # NEW — RECORD START + ITEM SHOWN → dense windows
├── extract-frames.sh              # EDIT — --window <start> <dur> <outdir> mode (fps=15)
├── showcaseVerdict.ts             # EDIT — ITEM_TOTAL 23
├── vm.sh                          # EDIT — dense extraction after standard pull
└── vm-showcase.ps1                # EDIT — RECORD START wallclock line in result file

tests/
├── denseWindows.test.ts           # NEW
└── showcaseVerdict.test.ts        # EDIT — new totals
```

**Structure Decision**: single-project vscripts + scripts layout (existing);
all new pure logic in `lib/`/`scripts/` so vitest covers it without the engine.

## Phase A — Code (TDD, local gates: vitest, tstl rc0, panorama tsc rc0)

1. `lib/elementalVisuals.ts` + tests: `BOW_ELEMENT` map, `PROJECTILE_BY_ELEMENT`
   (+ documented fallback set), `VICTIM_FX` constants,
   `arrowProjectileForItems(itemNames: string[]): string | undefined` with
   precedence fused > fire > frost > lightning; engine-side thin wrapper
   `arrowProjectileFor(caster)` reading `FindItemInInventory`.
2. Ability call sites: `EffectName: arrowProjectileFor(caster) ?? DEFAULT` in
   the four arrow abilities (default = each ability's current particle).
3. Modifier FX: burning + lightning gain `GetEffectName`/`GetEffectAttachType`
   per research.md R2 table; frost untouched (verify-only on camera).
4. Showcase: three solo bow steps (no `keepInventory`) inserted BEFORE the
   fuse chain in `ITEM_SHOWCASE`; totals 23 across labels/verdict/parse tests.
5. Dense pipeline: `denseWindows.ts` + tests; `extract-frames.sh --window`;
   `vm-showcase.ps1` RECORD START marker; `vm.sh` wiring.

## Phase B — VM record/verify loop (spec 003 workflow)

1. `REF=004-elemental-visuals bash scripts/vm.sh showcase` → mp4 + console.log
   + coverage + standard frames + `frames-dense/<bow>/`.
2. Frame review against SC-001/002 (projectiles distinguishable; victim
   flames/frozen/sparks in ≥2 consecutive dense frames); machine checks green
   (verdict PASS with 42/42 + 23/23).
3. Any render failure → swap to fallback particle (research.md R3) → re-run.
   Iterate until frame-PASS; ledger every run in review.md (spec 003 format).
4. Ship: PR onto main, deliverable clip copied to `~/Desktop/archer_Wars/`.

## Complexity Tracking

No violations — no new projects, no new dependencies, no gameplay surface.
