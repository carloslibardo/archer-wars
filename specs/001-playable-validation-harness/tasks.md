# Tasks: Playable-Validation Harness

**Input**: specs/001-playable-validation-harness/{spec.md, plan.md, research.md}
**Branch**: `feat/match-recording-video`
**Tests**: INCLUDED (owner asked to "ensure test"). Pure-logic changes are TDD; engine/VM behavior is verified by the recorded run + coverage ledger.

## Format: `[ID] [P?] [Story] Description`

- **[P]** = parallelizable (different files, no dep). Exact paths included.

---

## Phase 1: Setup

- [ ] T001 Confirm on branch `feat/match-recording-video`, tree clean except spec files. Run baseline Mac gates and record they pass: `npx tstl --project src/vscripts/tsconfig.json` (rc=0), `npx tsc --noEmit -p src/panorama/tsconfig.json` (rc=0), `bunx vitest run` (all green). This is the green baseline every later change is measured against.

---

## Phase 2: Foundational (blocks US1/US2)

**⚠️ Convar + shared modules that later stories depend on.**

- [ ] T002 [P] Register convar `archer_wars_validation` (tools-only, default "0") alongside the other `archer_wars_e2e*` convars in `src/vscripts/GameMode.ts` (near line 142). Description: "validation recording mode: all-7 classes + gold stipend + coverage ledger (tools only)".
- [ ] T003 [P] Create `src/vscripts/systems/validationMode.ts`:
  - `validationEnabled(): boolean` → `IsInToolsMode() && (Convars.GetInt("archer_wars_validation") ?? 0) > 0`.
  - `grantStipend(playerId, amount)` → `PlayerResource.ModifyGold(playerId, amount, true, ModifyGoldReason.UNSPECIFIED)`.
  - Pure knobs exported for tests: `STIPEND_PER_TICK`, `STIPEND_TICK_SECONDS`, `STIPEND_CAP` sized so a bot can afford the full validation build within ~12 min.
- [ ] T004 Create `src/vscripts/systems/validationLedger.ts` — pure aggregator (no engine globals in the pure core, mirrors `effectChecks.ts` split):
  - `class ValidationLedger` with `observeClass(playerId, heroName)`, `observeAbility(playerId, abilityName, gameTime)`, `observeItemBought(playerId, itemName, gameTime)`, `observeItemUsed(playerId, itemName, gameTime)`.
  - Each observe prints one `[COVERAGE] kind=<class|ability|item-bought|item-used> player=<id> name=<name> t=<gameTime>` line (dedup: only first occurrence per (kind,name) printed) so the VM console captures the stream.
  - `report(allClasses, allAbilities, allItems)` → structured `{ classes, abilities, items }` each with observed/missing lists (pure, unit-tested).

### Checkpoint: convar + validation modules exist, gates still green.

---

## Phase 3: User Story 1 — bots buy + use items in a real match (P1) 🎯 MVP

**Goal**: Bots complete real purchases and use items during real combat.
**Independent Test**: Unit tests prove the shop FSM commits + stays sticky; the recorded run's `[COVERAGE] kind=item-bought` lines are > 0 with ≥5 distinct items.

### Tests for US1 (write first, must fail)

- [ ] T005 [US1] Create `src/vscripts/bots/__tests__/botAgent.shop.test.ts`. Use the injectable `BotAgent` ctor (rng, canPath, ShopZone stub) + a hand-built `BotSnapshot`. Failing tests:
  1. **Commit while enemy visible but safe**: gold ≥ next.cost, nearest enemy beyond the safe band, not in zone → next state is `"shop"` (currently `"engage"`).
  2. **Sticky respawn beeline**: `shopOnRespawn` set, then a tick with a visible-but-distant enemy → stays `"shop"` and does not clear the flag until a purchase completes.
  3. **Do NOT shop under real threat**: enemy inside the safe band (imminent) → does not enter shop (safety preserved).
  4. **Retreat still wins**: low HP + enemy → `"retreat"`, not `"shop"`.
- [ ] T006 [US1] Run T005 → confirm FAIL for cases 1 & 2 (behavior not yet implemented).

### Implementation for US1

- [ ] T007 [US1] In `src/vscripts/bots/botAgent.ts` `nextState()` (lines 183-201): replace the `snap.enemies.length === 0 || snap.insideShopZone` gate with a **safe-enough** predicate: shop when `shouldShop` AND (in zone OR no enemy within a new `SAFE_SHOP_BAND` constant OR the bot is above a healthy-HP threshold). Keep the retreat check (line 188) ahead of it. Add `SAFE_SHOP_BAND` constant with a comment explaining the FFA thrash it fixes.
- [ ] T008 [US1] Make the respawn beeline sticky: `shopOnRespawn` is cleared only inside `shop()` after a successful purchase (`botAgent.ts:280` already does this) — remove the premature clear at `nextState:195` so a bot en route under distant fire keeps heading to shop; keep clearing when the build is complete (`next === undefined`).
- [ ] T009 [US1] Run T005 → all cases PASS. Run full `bunx vitest run src/vscripts/bots` green.
- [ ] T010 [US1] Fused-artifact merge for bots: in `botAgent.ts` `shop()` (line 269-282), after `AddItemByName(next.itemName)`, invoke the shared elemental-bow merge (`lib/elementalBow.ts`) — or dispatch the buy through `systems/shopPurchase.ts` — so a bot owning all 3 elemental bows receives the fused `item_elemental_bow`. Add/extend a unit test in `botAgent.shop.test.ts` asserting the merge helper is called when the 3 components are owned.
- [ ] T011 [US1] Run `npx tstl --project src/vscripts/tsconfig.json` (rc=0) — the whole vscripts tree transpiles with the changes.

### Checkpoint: shop FSM fixed + fused merge wired; bots will buy in a funded match.

---

## Phase 4: User Story 2 — full coverage observed + reported (P2)

**Goal**: All 7 classes in real combat; broad item build; machine-generated coverage ledger + gaps.
**Independent Test**: `parse-coverage.ts` over the run's `console.log` reports all 7 classes, ≥12/13 abilities, ≥12/19 items, with named gaps.

### Tests for US2 (write first)

- [ ] T012 [P] [US2] Create `src/vscripts/systems/__tests__/validationLedger.test.ts`: feeding observations then `report(...)` yields correct observed/missing partitions for classes/abilities/items; dedup works; a fully-covered set reports zero gaps.
- [ ] T013 [P] [US2] Extend `src/vscripts/bots/__tests__/shopBrain.test.ts`: a new `VALIDATION_BUILD_ORDER` (or `"validation"` tier) yields, across sequential `nextPurchase` calls with growing `owned`, a sequence that includes ≥1 active, ≥1 proc/stat, the 3 elemental bows, and terminates — covering a broad item set for the ledger.

### Implementation for US2

- [ ] T014 [US2] In `src/vscripts/bots/shopBrain.ts` add a `VALIDATION_BUILD_ORDER` (superset spanning actives + procs/stats + boots + the 3 elemental bows so the fused artifact forms) and make `nextPurchase`/`ShoppingTier` accept a `"validation"` tier. Run T013 → green.
- [ ] T015 [US2] In `src/vscripts/systems/e2eBots.ts` engine-drive branch (`start()`, the `engineDriveEnabled()` block ~line 220 and the `driveWithEngine` path): when `validationEnabled()`, (a) assign all 7 classes deterministically (round-robin `classSelect.forcePickForTest` over `botsToDrive()`, same list as `assignAllClassesForSkills` line 356) instead of `autoPickRandom`; (b) start a stipend timer (`validationMode.grantStipend` every `STIPEND_TICK_SECONDS` up to `STIPEND_CAP`); (c) construct + wire the `ValidationLedger` and call `observeClass` at assignment.
- [ ] T016 [US2] Drive the validation build tier in validation mode: when `validationEnabled()`, the engine-drive bots use the `"validation"` shopping tier (pass through `BotEngine`/profile or override the resolved `DifficultyParams.shoppingTier`). Confirm real matches (`startFill`, no convar) keep their difficulty-derived tier.
- [ ] T017 [US2] Emit ability + item observations: hook `ValidationLedger.observeAbility` where a bot cast fires in real combat (`botAgent.executeCast`/`fireArrow` or a central cast hook) and `observeItemBought`/`observeItemUsed` at the shop buy + item-use sites — guarded so it only runs when a ledger is installed (validation mode). Keep the hook cheap (dedup in ledger).
- [ ] T018 [US2] Create `scripts/parse-coverage.ts` (Mac-runnable, `bun run`): read a `console.log` path, grep `[COVERAGE]` lines, cross-reference against the known catalogs (7 classes / 13 abilities / 19 items + fused), print a coverage table + explicit gap list, and write `artifacts/match/<ts>/coverage.md`. Pull the canonical id lists from `itemCatalog.ts` / `heroPick.ts` / the ability list so it can't drift.
- [ ] T019 [US2] Run `npx tstl` (rc=0) + `bunx vitest run` (green) with all US2 changes.

### Checkpoint: a validation run will surface all 7 classes + broad items and produce a coverage ledger.

---

## Phase 5: User Story 3 — automated backstop green (P2)

- [ ] T020 [US3] Confirm the quality-gate coverage is complete on Mac: `bunx vitest run` over `src/vscripts/systems/qualityGate` + `itemCatalog.test.ts` (the 19-item pin) green; `missingCoverage()` has no gaps. If any of the 13 abilities / 19 items lacks a check, add it (rare — inventory says all covered).
- [ ] T021 [US3] Note the last green quality-gate VM run (`archer_wars_e2e_quality 1`, `artifacts/qgate/*/`), or fold a quality-gate pass into the VM session in Phase 6, so the exhaustive effect assertions are demonstrably current for this branch.

---

## Phase 6: User Story 4 — record, review, deliver (P3)

- [ ] T022 [US4] Update `scripts/vm-match.ps1`: add `+archer_wars_validation 1` to the launch args (keep `+archer_wars_bot_difficulty 3`, `+archer_wars_e2e_director 1`, engine-drive, `+archer_wars_e2e_kills 20`), and ensure the full `console.log` is retrieved into `artifacts/match/<ts>/` for the coverage parse.
- [ ] T023 [US4] Commit all changes (branch `feat/match-recording-video`), then run `bash scripts/vm.sh match` (VM: sync branch → tstl → panorama tsc → run task → poll result → stop VM). Capture the log to `$CLAUDE_JOB_DIR/tmp/`.
- [ ] T024 [US4] Run `bun run scripts/parse-coverage.ts <artifacts/match/<ts>/console.log>` → `coverage.md`. Verify SC-002 thresholds (7/7 classes, ≥12/13 abilities, ≥12/19 items) and SC-001 (>0 buys, ≥5 distinct items). If a threshold misses, diagnose from the log (systematic-debugging) and iterate.
- [ ] T025 [US4] Frame-verify the mp4 (ffmpeg stills at ledger timestamps): confirm on video a skill cast in combat, ≥1 item purchase, ≥1 item use. Trim load/tool-artifact intro.
- [ ] T026 [US4] Cut `~/Desktop/archer_Wars/real-bot-fight-v3-FULL.mp4` + `-v3-highlight.mp4`. Write the review (Desktop `.md` or message) citing timestamps for skill/purchase/use, the coverage counts, named gaps + how each is covered (backstop/follow-up), and the gold-stipend concession stated plainly.

---

## Phase 7: Polish

- [ ] T027 [P] Update memory file `archer-qgate-video-hollow-real-fight-jul09.md` with the v3 gap-close result (items proven, coverage ledger, stipend concession) and link the spec.
- [ ] T028 [P] Ensure `.specify/` scaffold + `specs/001-*` committed; no scratch files left (`git status`).
- [ ] T029 Final gate sweep: `npx tstl` (rc=0), `npx tsc --noEmit -p src/panorama/tsconfig.json` (rc=0), `bunx vitest run` (green). Report to Carlos: ready to retest.

---

## Dependencies

- Phase 1 → Phase 2 → (Phase 3 P1) → (Phase 4 P2) → Phase 6.
- Phase 5 (US3) is independent of US1/US2 code and can run any time after Phase 1 (parallel to Phase 3/4).
- Within US1: T005-T006 (failing tests) before T007-T010 (impl); T011 after.
- T015-T017 depend on T003/T004 (validation modules) + T007-T010 (bots actually buy) + T014 (validation build order).
- Phase 6 depends on all code phases committed.

## Parallel Opportunities

- T002, T003 parallel (different files).
- T012, T013 parallel (different test files).
- T027, T028 parallel.
- US3 (T020-T021) parallel with US1/US2 implementation.

## Success mapping

- SC-001 → T007-T010, T024. SC-002 → T012-T018, T024. SC-003 → T020-T021. SC-004 → T026. SC-005 → T024+T026 (ledger gaps reconciled against backstop).
