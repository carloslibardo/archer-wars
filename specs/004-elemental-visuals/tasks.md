# Tasks: Persistent Elemental Visual Identity (spec 004)

**Input**: plan.md, research.md, data-model.md, contracts/visuals-and-markers.md
**Branch**: `004-elemental-visuals` · TDD: tests first for all pure logic ·
Local gates after every phase: `bunx vitest run` · `npx tstl --project src/vscripts/tsconfig.json` · `npx tsc --project src/panorama/tsconfig.json`

## Phase 1: Setup

- [x] T001 Confirm clean baseline on branch `004-elemental-visuals` (off main feaa7f4): run the three local gates; record counts in commit message of first code commit.

## Phase 2: Foundational (blocking all stories)

- [x] T002 Write failing tests in `src/vscripts/lib/__tests__/elementalVisuals.test.ts`: BOW_VISUALS has exactly 4 entries with catalog-exact item names; 4 mutually distinct projectile paths; `arrowProjectileForItems([])` → undefined; phoenix→fire path; precedence fused>fire>frost>lightning for every 2-bow combination; unknown items ignored.
- [x] T003 Implement `src/vscripts/lib/elementalVisuals.ts` (pure, no engine globals): `BOW_VISUALS`, `PROJECTILE_BY_ELEMENT` incl. fused + documented fallback table from research.md R3, `VICTIM_FX` constants (fire flames / lightning strikes paths), `arrowProjectileForItems(itemNames: string[]): string | undefined`. Tests green.
- [x] T004 Add engine-side wrapper `arrowProjectileFor(caster: CDOTA_BaseNPC): string | undefined` in the same file guarded for tstl (reads `FindItemInInventory` for the 4 bow names — same lookup keys as `lib/arrowHitPipeline.ts`). tstl gate green.

## Phase 3: User Story 1 — every arrow carries the bow's element (P1)

**Goal**: projectile skin per shot from inventory, all four arrow abilities.
**Independent test**: vitest mapping/precedence + tstl build; on-camera in US4.

- [x] T005 [US1] Edit `src/vscripts/abilities/archer_arrow.ts:28` — `EffectName: arrowProjectileFor(caster) ?? "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf"`.
- [x] T006 [P] [US1] Same pattern in `src/vscripts/abilities/archer_spread_shot.ts:50` (default powershot).
- [x] T007 [P] [US1] Same pattern in `src/vscripts/abilities/archer_sniper_shot.ts:40` (default mirana arrow).
- [x] T008 [P] [US1] Same pattern in `src/vscripts/abilities/archer_explosive_arrow.ts:36` (default mirana arrow).
- [x] T009 [US1] Run gates; commit `feat(items): elemental bows skin every fired arrow (spec 004 US1)`.

## Phase 4: User Story 2 — victims visibly burn, freeze, spark (P1)

**Goal**: body-level FX on the existing proc modifiers; zero gameplay edits.
**Independent test**: gates green + FX constants asserted; on-camera in US4.

- [x] T010 [P] [US2] `src/vscripts/modifiers/modifier_burning_arrow.ts`: add `GetEffectName()` → huskar burning-spear debuff particle (from `VICTIM_FX`), `GetEffectAttachType()` → ABSORIGIN_FOLLOW. No other edits (FR-009).
- [x] T011 [P] [US2] `src/vscripts/modifiers/modifier_lightning_arrow.ts`: add `GetEffectName()` → disruptor thunder-strike buff particle, `GetEffectAttachType()` → ABSORIGIN_FOLLOW.
- [x] T012 [US2] `modifier_frost_arrow.ts`: verify-only — comment pointing at spec 004 SC-002 (frames arbitrate whether existing FX suffice). Run gates; commit `feat(items): burning + lightning victim FX on proc modifiers (spec 004 US2)`.

## Phase 5: User Story 3 — fused procs show rolled element (P2)

**Goal**: free via US2 — fused applies the SAME element modifiers (arrowHitPipeline `applyElementalEffect`), each now carrying its FX. Verification-only story.

- [x] T013 [US3] Add test in `src/vscripts/lib/__tests__/elementalVisuals.test.ts`: fused entry's element is "fused" for projectile purposes but `VICTIM_FX` contains NO fused entry (per-element only) — guards against someone adding a fake combined status FX later. Document in test comment: US3 on-camera evidence = fused window shows all three FX (forced all-proc).

## Phase 6: User Story 4 — frame-verified evidence run (P2)

**Goal**: solo bow windows + automatic dense frames; then the VM loop.

- [x] T014 [US4] Write failing tests: `src/vscripts/lib/__tests__/showcaseLabels.test.ts` — ITEM_SHOWCASE has 23 entries; entries 0-2 are phoenix/jotnar/raiju solo steps WITHOUT `keepInventory`; fuse chain (5 keepInventory entries, burst gem right after merge) intact later in list.
- [x] T015 [US4] Edit `src/vscripts/lib/showcaseLabels.ts`: prepend 3 solo bow steps (kind "proc", same procModifiers, no keepInventory); update doc comment (20→23, solo windows rationale). Tests green.
- [x] T016 [US4] Update `scripts/showcaseVerdict.ts` `ITEM_TOTAL` 20→23 + adjust `tests/showcaseVerdict.test.ts` healthyLog builder; verify parse-coverage tests still pass.
- [x] T017 [P] [US4] Write failing tests `tests/denseWindows.test.ts`: parses `RECORD START 2026-07-12 19:00:03`; ITEM SHOWN wallclock `07/12 19:02:32` → startSec = 148 (149−1 lead), durSec 8; clamps negative to 0; returns [] when RECORD START missing; only the 4 bow item names produce windows; year-boundary note (console.log has no year — assume RECORD START's year).
- [x] T018 [US4] Implement `scripts/denseWindows.ts` pure evaluator + CLI entry (`bun run scripts/denseWindows.ts <resultFile> <consoleLog>` → prints `label startSec durSec` lines). Tests green.
- [x] T019 [US4] Edit `scripts/extract-frames.sh`: add `--window <startSec> <durSec> <outdir>` mode → `ffmpeg -ss <start> -t <dur> -vf fps=15`; usage text updated; plain mode unchanged.
- [x] T020 [P] [US4] Edit `scripts/vm-showcase.ps1`: write `RECORD START <yyyy-MM-dd HH:mm:ss>` line into the result file immediately before launching ffmpeg capture.
- [x] T021 [US4] Edit `scripts/vm.sh` showcase target: after standard extraction, run denseWindows over pulled result+log and loop `extract-frames.sh --window` into `$OUTDIR/frames-dense/<label>/`; warn+skip when no windows.
- [x] T022 [US4] Run all gates; commit `feat(showcase): solo bow windows + automatic dense proc-window frames (spec 004 US4)`.

## Phase 7: Phase B — VM record/verify loop (sequential, spec 003 discipline)

- [x] T023 Run `REF=004-elemental-visuals bash scripts/vm.sh showcase` (2-job pattern from memory: trigger + bounded poll/pull; VM stopped after).
- [x] T024 Machine check: coverage.md Run Verdict PASS (42/42, 23/23, procs 0 missing, FUSED, heartbeats monotonic).
- [x] T025 Frame review (acceptance gate): read `frames-dense/<bow>/` per quickstart.md order — grade SC-001 (4 distinguishable projectiles) + SC-002 (flames / frozen / strikes, ≥2 consecutive frames each) + standard frames spot-check (icons/fuse unchanged). Any render miss → swap that element to fallback particle (research.md R3), rebuild, re-run T023. Ledger EVERY run in `specs/004-elemental-visuals/review.md` (spec 003 format: run ts, sha, parse verdict, frame verdict, defect).
- [x] T026 Write `specs/004-elemental-visuals/review.md` final: per-SC frame citations, run ledger, follow-ups.

## Phase 8: Polish & ship

- [x] T027 Copy accepted mp4 to `~/Desktop/archer_Wars/elemental-visuals-<date>.mp4`; brief note in `docs/RUNNING.md` (bows visibly skin arrows — manual verify line).
- [ ] T028 PR onto main (issue-skill conventions N/A — this repo), squash-merge after CI (arena.json gate known-red pre-existing → `--admin` if still red), verify MERGED before any branch cleanup.

## Dependencies

- Phase 2 blocks US1 (T005-T008 import the lib) and US2 (VICTIM_FX constants).
- US1, US2 independent of each other after Phase 2 (different files).
- US3 = test-only, after Phase 2.
- US4 code (T014-T022) independent of US1/US2 code but Phase B (T023+) needs ALL prior phases merged into the branch build.
- Phase B strictly sequential (one VM run at a time).

## Parallel opportunities

- T006/T007/T008 (distinct ability files) · T010/T011 (distinct modifiers) · T017 with T014-T016 (scripts vs vscripts) · T020 with T019.

## MVP

US1 alone (arrow skins) already delivers the reviewer's headline visible change; US2 completes the P1 pair. Ship only after Phase B frame-PASS — per spec, visual claims never ship log-only.
