# Implementation Plan: Trustworthy End-to-End Visual Evidence Run

**Branch**: `002-skill-showcase-recording` (continues @ `aca3f4d`) | **Date**: 2026-07-12 | **Spec**: [spec.md](spec.md)
**Input**: Feature specification from `specs/003-e2e-visual-evidence/spec.md`

## Summary

Produce one frame-verified recording proving every spec-002 fix: 42/42 two-hero
skill shots (Hook/Grapple visibly connect), 20/20 items rendering as icons in
the host hero's native inventory bar, the elemental-bow fuse as a visible 3→1
icon transition followed by a Burst Gem purchase, a camera that stays
follow-centered on the actor, and a pipeline whose verdict is issued only after
frame review — with hang detection so a frozen run can never masquerade as
evidence. Technical approach per [research.md](research.md): host-owned
demonstrator hero (already landed in `aca3f4d`), a no-clear fuse chain in the
item pass, staging hygiene ported to the skill pass, a server heartbeat log +
parser check, and a frames/review stage appended to the VM pipeline.

## Technical Context

**Language/Version**: TypeScript 5.x → Lua via TypeScriptToLua (`npx tstl`); Panorama TS → JS (`npx tsc`)
**Primary Dependencies**: Dota 2 Source 2 custom-game API (`@moddota/dota-lua-types`), Timers lib, ffmpeg (frame extraction, Mac-allowed on existing files)
**Storage**: none (artifacts on disk: `artifacts/showcase/<ts>/{aw-showcase.mp4, console.log, frames/, coverage}`)
**Testing**: vitest (pure libs: `showcaseLabels`, `parse-coverage`, `goldCommand`); frame review as acceptance gate; qgate 94/0 regression bar
**Target Platform**: Windows GCP VM (`scripts/vm.sh showcase`), tools-mode Dota client, 1600×900 gdigrab capture, 470 s
**Project Type**: game custom-mode + recording/verification pipeline
**Performance Goals**: full showcase (42 skill casts @2.4 s + 20 item steps @3.4 s + leads ≈ 175 s) fits the 470 s capture with margin
**Constraints**: NO mid-game `SetControllableByPlayer`/`SetOverrideSelectionEntity` on bot heroes (engine hang, f8de6bf); camera only via server `PlayerResource.SetCameraTarget`; qgate must stay pass=94 fail=0 (showcase paths gated on `IsInToolsMode() && archer_wars_e2e_showcase`); no local Mac game/dev-server runs (VM only); gcloud auth currently expired — **VM stages blocked until Carlos runs `! gcloud auth login`**
**Scale/Scope**: 3 vscript files, 1 pure-lib file, 1 parser script, 1 shell target, 1 doc, ~6 unit-test additions

## Constitution Check

No constitution file exists in this repo (`.specify/memory/` absent). House
rules applied as gates instead:

- [x] Tools-only: every new behavior gated behind `IsInToolsMode() && archer_wars_e2e_showcase` — zero normal-play impact (SC-008).
- [x] Forbidden-API gate: no control/selection reassignment of bot heroes anywhere in the diff.
- [x] Evidence gate: no PASS claim without frame citations (FR-008) — encoded in review.md template + workflow.

## Project Structure

### Documentation (this feature)

```text
specs/003-e2e-visual-evidence/
├── spec.md              # done
├── plan.md              # this file
├── research.md          # done — R1..R5 decisions
├── data-model.md        # entities: cast step, item step, evidence bundle
├── contracts/
│   └── log-markers.md   # console-log contract the parser + reviewer grep
├── quickstart.md        # exact run + verify commands (incl. auth unblock)
└── tasks.md             # /speckit.tasks output
```

### Source Code (repository root)

```text
src/vscripts/
├── systems/
│   ├── skillShowcase.ts     # MODIFY: clutter strip + heartbeat start
│   ├── itemShowcase.ts      # MODIFY: no-clear fuse chain, FUSED marker, stale comment rewrite
│   └── e2eBots.ts           # unchanged (aca3f4d wiring already correct)
├── lib/
│   └── showcaseLabels.ts    # MODIFY: keepInventory flag + reorder burst gem after fuse
scripts/
├── parse-coverage.ts        # MODIFY: heartbeat check, FUSED check, hang verdict
├── vm.sh                    # MODIFY: showcase target gains frames extraction on pull
└── extract-frames.sh        # CREATE: ffmpeg 1fps/3s + per-marker window extraction (Mac, existing files)
docs/RUNNING.md              # MODIFY: spacebar/follow-camera note
src/vscripts/lib/__tests__/  # showcaseLabels tests extended
scripts/__tests__/ or co-located parse-coverage tests
```

## Phase A — Code changes (Mac, unblocked, TDD)

1. **Fuse chain in the catalog** (`showcaseLabels.ts`): add optional
   `keepInventory?: true` to `ItemShowcaseEntry`; set it on
   `item_phoenix_shortbow`, `item_jotnar_warbow`, `item_raiju_longbow`,
   `item_elemental_bow`, `item_burst_gem`; move `item_burst_gem` to directly
   after `item_elemental_bow`. Unit tests: order (burst gem index =
   elemental bow index + 1), flag set on exactly those 5, total stays 20.
2. **Item pass honors the chain** (`itemShowcase.ts`):
   - `perform()` skips `clearShowcaseItems()` when `step.keepInventory`.
   - `merge` step: use already-held components (add any missing), call
     `fuseElementalBowsForShowcase`, then print `[SHOWCASE] ITEM FUSED` on
     success (keep existing MISSING line on failure).
   - Rewrite the stale bot-carrier NOTE comment (lines ~112-120) to describe
     the host-owned carrier reality.
3. **Skill pass staging hygiene** (`skillShowcase.ts`): strip
   `CLUTTER_MODIFIERS` (shared const — export from itemShowcase or move to a
   lib) from caster + victim in `perform()`; keep DUEL_OFFSET 450 + FaceTowards.
4. **Heartbeat** (`skillShowcase.ts` or a tiny shared helper): print
   `[SHOWCASE] HEARTBEAT t=<GameTime>` every 5 s from `start()` until the item
   pass's `[SHOWCASE] done`.
5. **Parser upgrades** (`parse-coverage.ts`): require — begin marker, 42/42
   coverage, item 20/20, `ITEM PROC MISSING` count 0, `ITEM FUSED` present,
   heartbeats strictly increasing with no >15 s game-time gap, final done
   marker. Missing/violated ⇒ exit non-zero with verdict `HANG` or `FAIL`.
   Unit tests per rule (happy, hang-truncated log, missing fuse).
6. **Frames tooling** (`scripts/extract-frames.sh` + `vm.sh` showcase pull
   step): after mp4 lands, extract 1 frame / 3 s into
   `artifacts/showcase/<ts>/frames/`; print the frames dir path.
7. **Docs**: RUNNING.md — follow-camera/spacebar note for manual play.

Gates after Phase A: `bunx vitest run` green; `npx tstl --project
src/vscripts/tsconfig.json` rc 0; `npx tsc --project src/panorama/tsconfig.json`
rc 0. Commit + push to `002-skill-showcase-recording`.

## Phase B — Recording + verification loop (VM, blocked on gcloud auth)

Precondition: Carlos runs `! gcloud auth login` (interactive, his-only).

1. `REF=002-skill-showcase-recording bash scripts/vm.sh showcase` (2-job
   pattern from the memory ledger: fire-and-forget trigger + bounded poll/pull
   jobs on fresh tunnel ports).
2. Pull `aw-showcase.mp4` + `console.log`; run `parse-coverage.ts` (must PASS
   incl. heartbeat + fuse checks); extract frames.
3. **Frame review (mandatory, the acceptance gate)** — read frames and record
   in `specs/003-e2e-visual-evidence/review.md`, citing file names:
   - SC-001: per-class sample — two heroes + correct label per cast window.
   - SC-002: SHADOW Hook (W) + Grapple Volley (R) windows — chain/pull visible.
   - SC-003: per-item sample — icon present in the HUD bar.
   - SC-004: Raiju step (3 bow icons) → fuse step (1 fused icon) → Burst Gem
     step (gem beside fused bow) → post-fuse victim status FX.
   - SC-005: sweep — focus hero in central region ≥95%, game clock advancing.
4. Any disagreement between log and frames ⇒ FAIL: fix, re-run Phase B. The
   review document records failed runs too (FR-008/SC-007).
5. On PASS: stop VM, deliver clip + review; update spec-002 review.md
   correction section to point at the new evidence; memory update; ship
   (PR onto main — PR #15 already merged the pre-`aca3f4d` state, so this is a
   new PR for `aca3f4d` + Phase A commits).

## Risk register

| Risk | Mitigation |
|---|---|
| Host hero bar shows victim (not caster) during skill pass confuses reviewer | review.md states whose bar is rendered; no bar claims in skill pass (spec edge case) |
| 6-slot inventory overflow in fuse chain (5 chain items max simultaneously = fused bow + gem = 2; pre-fuse 3 bows = 3) | fits; assert in unit test that chain never exceeds 6 concurrent |
| Force-proc leak into qgate | unchanged gating (`archer_wars_e2e_showcase` convar qgate never sets); SC-008 re-run |
| bg-job kills mid-record | schtask runs independently; bounded poll/pull jobs (proven recipe) |
| Fuse consumes components but `FindItemInInventory` race | fuse is synchronous; MISSING line already covers failure |

## Phase 2 note

Task breakdown → `tasks.md` via /speckit.tasks (next step).
