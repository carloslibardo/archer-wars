# Implementation Plan: Playable-Validation Harness

**Branch**: `feat/match-recording-video` | **Date**: 2026-07-10 | **Spec**: [spec.md](./spec.md)
**Input**: Feature specification from `specs/001-playable-validation-harness/spec.md`

## Summary

Make a single recorded engine-driven match **prove** that all 7 classes, 13 abilities, and 19 items (+ fused artifact) actually work: fix the bot shop pipeline so bots earn/spend gold and use items in real combat (real improvement), add a tools-only validation mode that guarantees all-7-class coverage + funds the full item build + emits a coverage ledger, keep the exhaustive automated backstop green, then re-record on the VM and deliver a trimmed video + honest written review to the Desktop.

## Technical Context

**Language/Version**: TypeScript 5.x → Lua via TypeScriptToLua (`src/vscripts`), Panorama TS → JS (`src/panorama`).
**Primary Dependencies**: Dota 2 Source 2 engine (tools mode), `@moddota/dota-lua-types`, Vitest for pure-logic unit tests.
**Storage**: N/A (no persistence for this feature; coverage ledger is a console event stream parsed Mac-side).
**Testing**: Vitest for pure modules (`bunx vitest run <path>`); VM engine run for the recording (`scripts/vm.sh match`). Mac-runnable gates only: `npx tstl`, `npx tsc --noEmit -p src/panorama/tsconfig.json`, `bunx vitest run`.
**Target Platform**: Dota 2 custom game; VM = GCP `archer-wars-dev` (Windows + T4).
**Project Type**: Single project (game vscripts + panorama + scripts).
**Performance Goals**: Recording ≤ ~15 min bounded match; think-loop unchanged (0.25s tick).
**Constraints**: NEVER run the game/build locally (VM only); bot changes must not regress real matches; no item seeding (authentic purchase path only); all existing gates stay green.
**Scale/Scope**: 9 bots, 7 classes, 13 abilities, 19+1 items, 1 recorded match.

## Global Constraints

- **No item seeding.** Items must be earned through the real purchase path (travel → in-zone → gold check → buy → own → use). Only gold may be granted (validation mode), and only to compress farming time.
- **Recording-only behavior is convar-gated** (`archer_wars_validation`, tools-only). Real matches (`startFill`) must be byte-for-byte unchanged in behavior except for the shop-commitment bot-AI fix, which is a deliberate real improvement.
- **Mac = transpile/typecheck/unit-test only.** Everything else runs on the VM.
- **Honest reporting.** Any catalog entry not shown on video must be named as a gap and covered by the backstop or a follow-up. Never imply the video proved something it didn't.
- **VM security invariants** (unchanged): GH token one-shot inline + scrubbed, never persisted; Steam/gcloud interactive is Carlos-only; VM stopped when idle.

## Constitution Check

No project constitution file present (`/.specify/memory/constitution.md` absent). Gate: PASS by default. Repo conventions applied instead: pure logic in vitest-testable modules, engine boundary thin, convar-gated tools behavior, TDD for the bot-AI change.

## Project Structure

### Documentation (this feature)

```text
specs/001-playable-validation-harness/
├── spec.md              # done
├── research.md          # done (root-cause evidence + decisions)
├── plan.md              # this file
├── tasks.md             # next (/speckit.tasks)
└── checklists/
    └── requirements.md  # done (all pass)
```

### Source Code (repository root)

```text
src/vscripts/
├── bots/
│   ├── botAgent.ts          # MODIFY — shop-commitment fix (Cause B); route buys so fused-bow merge fires
│   ├── shopBrain.ts         # MODIFY — validation build order (broad item coverage) behind a tier
│   ├── __tests__/
│   │   ├── botAgent.shop.test.ts   # CREATE — shop-commitment + sticky-respawn TDD
│   │   └── shopBrain.test.ts       # MODIFY — validation build-order coverage
│   └── botEngine.ts         # (read) profile resolution — unchanged
├── systems/
│   ├── e2eBots.ts           # MODIFY — validation mode: all-7 classes + stipend + ledger wiring on engine-drive path
│   ├── validationLedger.ts  # CREATE — coverage observer, prints [COVERAGE] events; pure-ish, unit-tested
│   ├── validationMode.ts    # CREATE — convar read + stipend granter (tools-only)
│   ├── __tests__/
│   │   └── validationLedger.test.ts # CREATE — ledger aggregation + gap reporting
│   ├── shopPurchase.ts      # (read) real purchase path / elemental-bow merge
│   └── classSelect.ts       # (read) forcePickForTest — reused for all-7 assignment
└── lib/
    ├── elementalBow.ts      # (read) fused-artifact merge rule
    └── itemCatalog.ts       # (read) SHOP_ITEMS source of truth (19)

scripts/
├── vm-match.ps1             # MODIFY — launch with +archer_wars_validation 1; capture console for ledger parse
├── vm.sh                    # (read) match subcommand — unchanged
└── parse-coverage.ts        # CREATE — Mac-side: console.log → coverage ledger + gaps report (bun run)
```

**Structure Decision**: Single-project game repo. Bot-AI fix lives with the bots; validation mode lives in `systems/` behind a convar; the coverage parse is a standalone Mac-runnable script consuming the VM's captured `console.log`.

## Approach (by user story)

- **US1 — bots buy + use items (P1).** (a) TDD the shop-commitment fix in `botAgent.ts`: commit to shop when safe-enough (no immediate threat / nearest enemy beyond a band) even with enemies visible, and make the respawn beeline sticky until a purchase completes. (b) Route bot purchases so the fused elemental-bow merge fires (call the shared merge, or dispatch through `shopPurchase`), so owning the 3 elemental bows yields `item_elemental_bow`. (c) Fund the economy via the validation-mode stipend so thresholds are crossed. Item *use* already exists (retreat casts burst gem `botAgent.ts:260`; proc/stat items resolve in `arrowHitPipeline`); the ledger records it.
- **US2 — full coverage observed + reported (P2).** Validation mode assigns all 7 classes deterministically (round-robin `forcePickForTest` over the 9 bots) on the engine-drive path; the validation build order is broadened to surface actives + procs + an elemental bow + the fused artifact; `validationLedger` records class/ability/item observations with bot + timestamp; `parse-coverage.ts` emits the ledger + named gaps.
- **US3 — automated backstop green (P2).** Run the existing quality gate (`archer_wars_e2e_quality 1`) on the VM (or confirm last green run) over all 13 abilities + 19 items; `missingCoverage()` guarantees no silent regression. No new code unless a check is missing.
- **US4 — deliverable (P3).** Re-record on the VM, trim load/tool artifacts, cut a full + highlight clip to `~/Desktop/archer_Wars/`, and write a review citing timestamps (skill cast, item purchase, item use) + the coverage counts + any gaps + the stipend concession.

## Complexity Tracking

No constitution violations. One justified concession is tracked in research.md Decision 3 (gold stipend vs. item seeding) — the minimal deviation needed to surface the full item build within a bounded recording while keeping the purchase path authentic.
