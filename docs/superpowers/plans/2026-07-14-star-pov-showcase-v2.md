# Star-POV Showcase v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** VM-recorded 20-kill FFA where player 0's own Drow hero is bot-piloted, always centered via `dota_camera_lock`, and wins.

**Architecture:** New tools-only convar `archer_wars_e2e_star` flips three things: player 0's class is forced to Drow, player 0 joins the bot-engine roster (unfair tier, foes capped at hard via `STAR_FOE_TIERS`), and the arrow pipeline applies a hidden star damage edge. Camera is the engine's own locked camera — no director.

**Tech Stack:** TypeScript→Lua (tstl), vitest on Mac, PowerShell VM harness.

## Global Constraints

- Every new knob is `IsInToolsMode()` + convar-gated, default off — normal play byte-identical.
- Never commit compiled Lua/JS. Bun runner. Strict TS.
- Spec: `docs/superpowers/specs/2026-07-14-star-pov-showcase-v2-design.md`.

---

### Task 1: `STAR_FOE_TIERS` + `starTierForBot` (difficulty.ts)

**Files:**
- Modify: `src/vscripts/bots/difficulty.ts`
- Test: `src/vscripts/bots/__tests__/difficulty.test.ts`

**Interfaces:**
- Produces: `starTierForBot(isStar: boolean, foeIndex: number): DifficultyParams`; `STAR_FOE_TIERS: readonly BotDifficulty[]` = `["easy","easy","easy","medium","medium","medium","hard","hard","hard"]`.

- [ ] **Step 1: Failing tests** — star→unfair; foe spread verbatim 3/3/3; wrap past nine.
- [ ] **Step 2: Run `bun run test -- difficulty` — FAIL (not exported).**
- [ ] **Step 3: Implement (mirror `showcaseTierForBot`).**
- [ ] **Step 4: Tests pass.**
- [ ] **Step 5: Commit** `feat(star-pov): STAR_FOE_TIERS + starTierForBot — star unfair, foes capped at hard`

### Task 2: `starAdjustedDamage` pure helper (new lib file)

**Files:**
- Create: `src/vscripts/lib/starBoost.ts` (pure, no engine globals)
- Modify: `src/vscripts/lib/arrowHitPipeline.ts` (apply before `ApplyDamage`)
- Test: `src/vscripts/lib/__tests__/starBoost.test.ts`

**Interfaces:**
- Produces: `starAdjustedDamage(damage: number, attackerIsStar: boolean, targetIsStar: boolean): number` — ×1.25 attacker-star, ×0.85 target-star, identity otherwise; exported consts `STAR_DAMAGE_MULT = 1.25`, `STAR_SHIELD_MULT = 0.85`.
- Pipeline side: reads `Convars.GetInt("archer_wars_e2e_star")` + `IsInToolsMode()` once per hit; star id is player 0; attacker/target ids via `GetPlayerOwnerID()`.

- [ ] **Step 1: Failing tests** — boost, shield, identity, never-both (self-hit guard is pipeline's, helper treats both-true as attacker-wins boost only? NO — helper multiplies both if both true; test documents pipeline never passes both).
- [ ] **Step 2: FAIL run.**
- [ ] **Step 3: Implement helper + pipeline wiring.**
- [ ] **Step 4: Tests pass; `bun run build` clean.**
- [ ] **Step 5: Commit** `feat(star-pov): hidden star combat edge in arrow pipeline (x1.25 out / x0.85 in)`

### Task 3: convar + e2eBots star mode

**Files:**
- Modify: `src/vscripts/GameMode.ts` (register `archer_wars_e2e_star`, next to the other e2e convars)
- Modify: `src/vscripts/systems/e2eBots.ts`:
  - `starEnabled()` = tools + convar.
  - `assignClassesForDrive()`: when star, `this.classSelect.forcePickForTest(0 as PlayerID, ALLOWED_ARCHER_HEROES[2])` FIRST (before bot class assignment; before the t=2 overlay dismiss).
  - `botsToDrive()`: include player 0 despite `IsFakeClient` guard when star mode (`if (!PlayerResource.IsFakeClient(playerId) && !(starEnabled() && playerId === 0)) continue;`).
  - `driveWithEngine()`: `buildStarMap(roster)` when star — player 0 → `starTierForBot(true, 0)`, foes → `starTierForBot(false, i++)`; takes precedence over diffmix; log `[star]`.

**Interfaces:**
- Consumes: Task 1 `starTierForBot`.

- [ ] **Step 1: Failing test** — pure map-shape test if extractable; otherwise botEngine print-spy proves player 0 maps to unfair via `perBotDifficulty` (existing mechanism already tested — add map-content test for `buildStarMap`-equivalent pure function `starDifficultyMap(roster, isStarSeat)` if practical; else skip to engine wiring, VM log covers).
- [ ] **Step 2–4: Implement, `bun run build` + full vitest green.**
- [ ] **Step 5: Commit** `feat(star-pov): archer_wars_e2e_star — player 0 Drow, engine-driven, star difficulty map`

### Task 4: recording script update

**Files:**
- Modify: `scripts/vm-showcase-match.ps1`

Changes: launch args swap follow/diffmix/director for `+archer_wars_e2e_star 1 +dota_camera_lock 1`; result scan section `--- STAR ---` (bot-added lines, `kill credited: player 0`, and `STAR RESULT: win=yes|no` from `[E2E] WIN player 0`); star loss ⇒ `MATCH FAIL` even on completed match; keep validation/kills-20/full-wait/chapters.

- [ ] **Step 1: Edit script; review diff by eye (no local runner for ps1).**
- [ ] **Step 2: Commit** `feat(star-pov): showmatch records star-POV via camera lock, verifies star win`

### Task 5: VM run + frame-review delivery gate

- [ ] Parallel-session check (VM status TERMINATED / no fresh result files).
- [ ] `bash scripts/vm.sh showmatch`; poll; pull artifacts.
- [ ] Gate: ffprobe valid; ≥6 frames spread across video show (a) Drow centered at multiple t (camera moved), (b) player 0 K/D/A rising, (c) items in HUD, (d) win screen + `[E2E] WIN player 0`. Any miss = FAILED run, iterate.
- [ ] Ledger update in spec + commit + push.
