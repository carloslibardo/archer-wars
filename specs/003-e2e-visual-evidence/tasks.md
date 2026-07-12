# Tasks: Trustworthy End-to-End Visual Evidence Run

**Input**: specs/003-e2e-visual-evidence/{spec,plan,research,data-model}.md + contracts/log-markers.md
**Branch**: `002-skill-showcase-recording` (continue @ `aca3f4d`)
**TDD**: yes (pure libs get failing test first). Gates after every code task: `bunx vitest run` · `npx tstl --project src/vscripts/tsconfig.json` · `npx tsc --project src/panorama/tsconfig.json`.
**Hard constraints**: no `SetControllableByPlayer`/`SetOverrideSelectionEntity` on bot heroes; all new behavior gated `IsInToolsMode() && archer_wars_e2e_showcase`; no local game runs — VM only; ffmpeg on existing files allowed on Mac.

## Phase 1: Setup

- [ ] T001 Confirm working tree on `002-skill-showcase-recording` @ `aca3f4d`, clean status; `git log --oneline -1` cited in commit trailer of first Phase A commit (repo: `~/carlos/projects/archer-wars`)

## Phase 2: Foundational (blocking — log-marker contract)

- [ ] T002 [P] Extend `scripts/parse-coverage.ts` tests FIRST (failing): heartbeat rules (present / strictly increasing / gap ≤ 15 s / truncated-log ⇒ HANG exit 2), `ITEM FUSED` exactly once and before burst-gem `ITEM SHOWN`, PROC MISSING count 0, verdict exit codes per `contracts/log-markers.md` — test file next to existing parser tests
- [ ] T003 Implement the new checks in `scripts/parse-coverage.ts` (PASS=0 / FAIL=1 / HANG=2, reasons printed); run tests green

## Phase 3: US1 — Two-Hero Skill Evidence (P1)

**Goal**: every cast a two-shot; Hook/Grapple visibly connect. **Independent test**: frames from skill segment show 2 heroes + correct label per cast.

- [ ] T004 [US1] Move `CLUTTER_MODIFIERS` const to `src/vscripts/lib/showcaseLabels.ts` (or new tiny lib) and export; update `src/vscripts/systems/itemShowcase.ts` import
- [ ] T005 [US1] In `src/vscripts/systems/skillShowcase.ts` `perform()`: strip `CLUTTER_MODIFIERS` from caster + victim before parking/facing (victim park at DUEL_OFFSET 450 + FaceTowards already landed in `aca3f4d` — keep)
- [ ] T006 [US1] Add heartbeat: in `skillShowcase.start()` begin 5 s `Timers` loop printing `[SHOWCASE] HEARTBEAT t=<GameRules.GetGameTime()>`; stop after the item pass prints final `[SHOWCASE] done` (pass a stop hook through `onComplete` chain or a module-level flag in `src/vscripts/systems/skillShowcase.ts` + `itemShowcase.ts`)
- [ ] T007 [US1] Gates + commit `feat(showcase): skill-pass staging hygiene + heartbeat (spec 003 US1)`

## Phase 4: US2 — Items Render in a Real Inventory Bar (P1)

**Goal**: 20 icons in host hero's bar; fuse 3→1 visible; Burst Gem beside fused bow; post-fuse element FX on victim. **Independent test**: frames per item step show icon in HUD bar; fuse-chain frames show icon transition.

- [ ] T008 [P] [US2] TDD in `src/vscripts/lib/__tests__/` (showcaseLabels tests): failing tests — `keepInventory` set on exactly {phoenix_shortbow, jotnar_warbow, raiju_longbow, elemental_bow, burst_gem}; `index(item_burst_gem) === index(item_elemental_bow) + 1`; total 20; chain concurrent-slot count ≤ 6
- [ ] T009 [US2] Implement in `src/vscripts/lib/showcaseLabels.ts`: add `keepInventory?: true` to `ItemShowcaseEntry`, set on the 5 chain entries, reorder `item_burst_gem` directly after `item_elemental_bow`; tests green
- [ ] T010 [US2] In `src/vscripts/systems/itemShowcase.ts` `perform()`: skip `clearShowcaseItems()` when `step.keepInventory`
- [ ] T011 [US2] In `itemShowcase.ts` `trigger()` `merge` case: use already-held components (add only missing ones), call `fuseElementalBowsForShowcase`, print `[SHOWCASE] ITEM FUSED` on success (keep MISSING line on failure)
- [ ] T012 [US2] Rewrite stale bot-carrier NOTE comment in `itemShowcase.ts` (~lines 112-120) to describe host-owned carrier (player 0) reality + why the bar now renders
- [ ] T013 [US2] Gates + commit `feat(showcase): no-clear fuse chain + FUSED marker (spec 003 US2)`

## Phase 5: US3 — Centered Camera (P2)

**Goal**: focus hero centered ≥95% samples; both actors in frame on two-hero steps. **Independent test**: frame sweep measurement.

- [ ] T014 [P] [US3] `docs/RUNNING.md`: add follow-camera note (server `SetCameraTarget` lock during showcase; manual play = hold Space to center own hero); commit `docs(running): follow-camera notes`
- [ ] T015 [US3] Verify (code read, no change expected): every `perform()` path sets `PlayerResource.SetCameraTarget(0, actor)` before cast/trigger in both `skillShowcase.ts` and `itemShowcase.ts`; record confirmation in `specs/003-e2e-visual-evidence/review.md` skeleton

## Phase 6: US4 — Evidence Workflow That Cannot Lie (P2)

**Goal**: one invocation → mp4 + log + parse verdict + frames; verdict only after frame review. **Independent test**: pipeline dry-run emits all artifacts.

- [ ] T016 [P] [US4] Create `scripts/extract-frames.sh`: `ffmpeg -i <mp4> -vf fps=1/3 <outdir>/frame_%04d.png` with arg validation + prints outdir (Mac-allowed: ffmpeg on existing file)
- [ ] T017 [US4] In `scripts/vm.sh` showcase target: after mp4 pull, invoke `scripts/extract-frames.sh` and run `bun run scripts/parse-coverage.ts` on the pulled console.log; echo verdict + frames path
- [ ] T018 [US4] Create `specs/003-e2e-visual-evidence/review.md` skeleton: one section per SC-001..SC-008 with "Frames cited:" placeholder + FAIL-run ledger table (run ts, verdict, disagreement)
- [ ] T019 [US4] Gates + commit `feat(pipeline): frames extraction + verdict wiring (spec 003 US4)` + push branch

## Phase 7: Recording + acceptance loop (BLOCKED: Carlos must run `! gcloud auth login` first)

- [ ] T020 Preflight: `gcloud auth list` shows fresh token; VM TERMINATED; no stale IAP tunnels (`pkill -f start-iap-tunnel`)
- [ ] T021 Fire `REF=002-skill-showcase-recording bash scripts/vm.sh showcase` (bg); verify via bounded SSH probe that dota2.exe launched + HEAD == pushed sha
- [ ] T022 Poll/pull with bounded self-contained jobs (~140 s each, fresh tunnel port 2223) until `C:\aw-showcase-result.txt` shows `showcase done`; scp mp4 + console.log → `artifacts/showcase/<ts>/`
- [ ] T023 Run parse verdict + frame extraction (auto via T017); if FAIL/HANG → record in review.md ledger, fix, repeat from T021
- [ ] T024 FRAME REVIEW (acceptance gate): Read frames; fill `specs/003-e2e-visual-evidence/review.md` per SC with frame filenames — SC-001 two-shot+label per class sample; SC-002 Hook/Grapple chain visible; SC-003 icon-in-bar per item; SC-004 3-bows → fused → +BurstGem → victim FX; SC-005 centering ≥95% + clock advancing. Any log/frame disagreement ⇒ FAIL, iterate
- [ ] T025 SC-008 regression: confirm diff touches no gameplay files outside tools-gated paths; if any effect file touched, re-run qgate on VM (`vm.sh qgate`) and require pass=94 fail=0
- [ ] T026 Stop VM (`bash scripts/vm.sh stop`)

## Phase 8: Polish & delivery

- [ ] T027 Copy final clip to `~/Desktop/archer_Wars/` with descriptive name; update `specs/002-skill-showcase-recording/review.md` correction section to point at spec-003 evidence
- [ ] T028 Open PR (new — PR #15 predates `aca3f4d`) `002-skill-showcase-recording` → `main` with review.md summary + frame citations; report to Carlos for retest
- [ ] T029 Update memory file `archer-spec002-showcase-camera-convar-jul10.md` with spec-003 outcome + any new gotchas

## Dependencies

- Phase 2 (parser contract) blocks T017/T023 wiring checks but NOT US1/US2 vscript work → T002-T003 ∥ T004-T013.
- US1 (T004-T007) and US2 (T008-T013) touch different functions; T004 (shared const move) precedes T005 and T010's import — do T004 first, then US1/US2 parallel.
- Phase 7 strictly after Phases 2-6 pushed AND gcloud reauth (external blocker).
- MVP = US1+US2 recorded + frame-verified; US3 is measured on the same recording; US4 is the harness that produces it.

## Parallel example

After T004: T005-T007 (skillShowcase) ∥ T008-T013 (showcaseLabels+itemShowcase) ∥ T002-T003 (parser) ∥ T014/T016/T018 (docs/scripts/skeleton).
