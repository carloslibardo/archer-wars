# Publish Quality Gate — Design

**Date:** 2026-07-08
**Status:** Approved-pending-review (Carlos requested full plan before any execution)
**Driver:** Carlos wants to publish the game. Two rounds of playtest bugs ("W/R don't pull", "ice bow does nothing") passed the existing smoke because it only verifies *cast released* (cooldown started), never the *effect*. Passive shop items are never exercised at all, and no item is ever bought through the real shop flow.

## Goal

One command runs a full automated certification on the Windows VM:
**every class × every ability verified at effect level, every shop item bought through the real shop and verified at effect level, plus a full bot match — all screen-recorded — producing a single PASS/FAIL report.** Publish requires the gate green.

## Evidence: why the current smoke is insufficient

| Escaped bug | Why smoke passed |
|---|---|
| W/R grapple: no pull, no chain (reported broken twice) | `SkillsExercise.verify()` checks only `GetCooldownTimeRemaining() > 0` — the cast released, the *effect* failed |
| Jötnar's Warbow: no cold visual/damage/slow | Passive items are not in `ACTIVE_ITEMS`; never exercised anywhere |
| Any shop/gold regression | Items granted via `AddItemByName`, real `archer_wars_shop_buy_request` path untested end-to-end |

## Scope

1. **Phase A — Ability effect sweep.** One bot per class (all 7, tier gates bypassed — existing `e2eBots` + `ClassSelect` path). Every ability cast in isolation (existing `SkillsExercise` cadence), but each cast now also runs an **effect assertion** from a registry: damage landed, target displaced, modifier applied, unit spawned — per-ability ground truth.
2. **Phase B — Item sweep (buy + effect).** For every entry in the shop catalog (`src/vscripts/lib/itemCatalog.ts` is the source of truth):
   - **Buy check:** teleport the bot into `ShopZone`, grant exact gold, fire the real `archer_wars_shop_buy_request` event, assert gold spent AND item in inventory (covers the 2026-07-06 "buy Ward, nothing appears" class of bug).
   - **Effect check:** actives → cast + effect assertion; passives → fire arrows at a victim until the expected proc/stat shows (attempt cap derived from KV `proc_chance`; 100%-proc items need 1 arrow); stat items (boots, reinforced bow) → assert stat delta after grant.
   - **Coverage is enforced:** a catalog item with no assertion entry is itself a FAIL — the gate can't silently under-cover as the shop grows.
3. **Phase C — Match regression.** Existing bounded e2e bot match (kills → score → win) runs after the sweeps; win screen reached = PASS.
4. **Recording + report.** ffmpeg desktop capture for the whole run (existing pattern). Harness prints `[QGATE] MARK <phase>/<subject> t=<GameTime>` lines; the runner converts them into a chapter index next to the mp4 so any FAIL maps to a video timestamp. Runner writes `aw-qgate-result.txt` with per-check verdicts + summary and exits non-zero on any FAIL or script error.
5. **Fix loop.** Run gate → each FAIL gets root-cause fix (systematic-debugging) → rerun → repeat until green. Seeded known-reds: **W/R grapple pull** and **ice bow frost proc** (both reported broken on retail macOS after confirmed fresh-lua load — they are real bugs, and Phase A/B assertions must reproduce them or the assertions are wrong).

## Non-goals

- Retail-client automation (Steam retail can't be driven headlessly; tools mode only).
- Tooltip/HUD pixel checks (covered by existing `vm-smoke-skills.ps1` hover sweep).
- Balance/tuning judgments — the gate checks "works", not "feels good".
- Mac-native automation. **Known limitation:** the gate runs the Windows tools-mode client. The earlier motion-controller bug was retail-macOS-specific; logic-level assertions (displacement measured server-side) still catch that class, but purely client-side rendering differences on macOS remain a short manual checklist (last section).

## Architecture

New `src/vscripts/systems/qualityGate/` module, engaged by tools-only convar `archer_wars_e2e_quality 1` (composes with existing `archer_wars_e2e 1`):

- `effectChecks.ts` — pure-ish registry: per ability/item name, `snapshot(ctx)` before cast and `assert(ctx, snap)` at verify time. Unit-testable shapes (thresholds, attempt-cap math) in plain functions.
- `qualityGate.ts` — orchestrator: reuses `SkillsExercise`'s cast/verify timer cadence but replaces the cooldown-only verify with cooldown check **AND** effect assertion; then runs the item buy+effect sweep; then hands off to the normal e2e match loop. Emits `[QGATE]` verdict + MARK lines.
- `scripts/vm-qgate.ps1` — VM runner: resourcecompile → ffmpeg record → launch tools mode with `+archer_wars_e2e 1 +archer_wars_e2e_quality 1` → wait → parse console.log into `aw-qgate-result.txt` + `aw-qgate-chapters.txt` → nonzero exit on FAIL.
- `scripts/vm.sh qgate` — Mac-side: start VM if stopped, sync repo, trigger the `aw_qgate` scheduled task (Interactive principal — same session-1 requirement as existing smokes), poll for completion, scp back mp4 + result + chapters + console.log, print summary, stop VM.

### Effect assertion ground truths (Phase A)

| Ability | Assertion (server-side, at verify) |
|---|---|
| archer_arrow / spread_shot / sniper_shot / explosive_arrow (+ variants) | victim HP dropped since snapshot |
| archer_hook / archer_grapple_volley | victim displaced ≥ 250u toward caster since snapshot AND (`modifier_grapple_pull` active OR `modifier_grapple_stun` seen) |
| archer_holy_arrow / archer_detonate | victim HP dropped |
| archer_fade | caster has `modifier_archer_fade` |
| archer_scout_bird | a controllable `npc_archer_scout_bird` owned by caster exists |
| archer_locate | cooldown-only (vision not cheaply assertable) — explicitly tiered as "cast-verified" in the report |

### Item assertions (Phase B, keyed off itemCatalog)

- Actives (ward, swap/sacrificial/burst/pull/vision gems): cast + per-item effect (ward unit exists; pull gem = displacement; burst = HP drop; swap = positions exchanged; vision/sacrificial = cast-verified tier).
- Elemental bows (phoenix/jotnar/raiju/elemental): fire arrows until `modifier_burning_arrow` / `modifier_frost_arrow` (+ HP drop from frost_damage) / `modifier_lightning_arrow` appears; cap = ceil(ln(0.001)/ln(1−proc/100)) attempts.
- Stat passives (reinforced bow, boots family, eagle eye, welling/elven/enchanted boots): stat delta (ideal speed, damage on next arrow, vision) after grant.
- Counter passives (dual arrows, astral compass): fire `hits_needed` arrows, assert extra damage instance / mana gain.
- Sustain passives (lifesteal mask, mana siphon, marksman's luck tiers): sampled — fire N arrows, assert heal event / mana steal / ≥1 crit-sized hit within cap.
- Recipe-only entries (native-shop recipes): buy-path exempt (native flow), effect covered via the final item.

## Gate criteria (publish checklist)

1. `npx tstl --project src/vscripts/tsconfig.json` exit 0; vitest suite green (local — allowed class).
2. VM quality gate: **0 script errors, 0 FAILs** across Phase A (7 classes × full kit), Phase B (full catalog), Phase C (win reached).
3. Video artifacts reviewed once per release candidate (chapters make this minutes, not an hour).
4. Manual Mac sanity pass (15 min, checklist in PUBLISHING.md): launch, pick each of 2–3 classes, one grapple, one ice-bow arrow, one item buy, one full round — catches macOS-client-only rendering issues the VM can't.

## Risks

- **Tools-mode vs retail divergence** — mitigated by server-side logic assertions + manual Mac pass; accepted residual.
- **Flaky sampled assertions (crit/lifesteal)** — caps sized for <0.1% false-fail; retries allowed once per sampled check.
- **Runtime** — ~13 abilities × 7 classes ≈ 50 casts (existing) + ~25 items × (buy + effect ≤ 30 arrows) — bounded to ~15 min wall; runner window sized accordingly.
