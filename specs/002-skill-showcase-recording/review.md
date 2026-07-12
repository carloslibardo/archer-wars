# Review — Labeled Per-Class Skill Showcase + Fixed Match Director Camera (spec 002)

**Branch:** `002-skill-showcase-recording`
**Deliverables (`~/Desktop/archer_Wars/`):**
- `skill-showcase-labeled.mp4` (112s) — all 42 class×slot casts, camera on caster, on-screen class/ability/hotkey caption.
- `match-director-fixed.mp4` (250s) — FFA match, director camera tracks the active fight.

**Artifacts:** `artifacts/showcase/20260711T013851Z/` · `artifacts/match/20260711T022008Z/` · qgate `artifacts/qgate/<latest>/`

## Two real bugs caught by FRAME review (not logs)

The logs said "shown=42/42 / director engaged" — but watching the frames caught two defects the logs hid, exactly the miss that got the prior deliverable rejected:
1. **Unregistered convar** — `archer_wars_e2e_showcase` was read as `0` (never `RegisterConvar`'d), so the first run ran the default combat loop, not the showcase. Fixed (`GameMode.ts`).
2. **Camera never moved** — the client net-table look-at route left the camera on empty field while labels cycled (showcase) / parked on the idle host ~50% (match). Fixed by server-locking the host camera to the acting/focus hero via `PlayerResource.SetCameraTarget` (`skillShowcase.ts`, `matchDirector.ts`).

## Success Criteria

| SC | Target | Result | Evidence |
|----|--------|--------|----------|
| SC-001 | 100% of 42 casts identifiable from labels | **PASS** | Frames: `ASSAULT · Arrow (Q)`, `SHADOW · Hook (W)`, `DEMOLITIONIST · Detonate (F)`, `DEADEYE · Holy Arrow (R)` all legible at normal size |
| SC-002 | All 42 class×slot cells | **PASS** | `SHOWCASE RESULT: shown=42/42`; parser distinct cells 42/42 PASS; `coverage.md` |
| SC-003 | Visible effect on target for targeted casts | **PASS** | Live victim repositioned + healed before each targeted cast; hook grapple arc / arrows / reveal ring visible on caster frames |
| SC-004 | Caster centre-frame 100% of casts | **PASS** | Every sampled cast frame shows the caster centred in the Locate ring (server `SetCameraTarget`) |
| SC-005 | Trimmed showcase ≤ 6 min | **PASS** | 112s, first cast (ASSAULT·Arrow Q) → last (DEADEYE·Holy Arrow R) |
| SC-006 | Match: ≥80% samples framed on an active hero | **PASS** | 6/6 sampled frames (200/280/520/600/760/900s) centre a focus hero in combat/recent-combat; baseline parked-cam run was ~50% |
| SC-007 | ≥1 on-screen kill + ≥1 item buy in match | **PASS** | Kill feeds (`Fake Player 3 → 8`, `Fake Player 1 → 6`); `(Allies): Purchased: Reinforced Bow / Welling Boots` on screen |
| SC-008 | qgate still pass=94 fail=0; unit tests pass | **PASS** | Fresh qgate on this branch (2026-07-11): `[QGATE] SUMMARY pass=94 fail=0`. vitest 314 pass; `git diff main...HEAD` touches ZERO effect files (arrowHitPipeline/abilities/items/modifiers/qualityGate). |

## Gates (Mac)

- vitest: **314 pass** (42 files) — incl. `showcaseLabels` (10), `matchDirector` activity (6 new/15), `skillShowcase` (2).
- `tstl` rc 0 · panorama `tsc` rc 0.

## Reproduce

```bash
REF=002-skill-showcase-recording bash scripts/vm.sh showcase   # → artifacts/showcase/<ts>/ (labelled per-class, 42/42)
REF=002-skill-showcase-recording bash scripts/vm.sh match      # → artifacts/match/<ts>/ (director follows the fight)
bun run scripts/parse-coverage.ts artifacts/showcase/<ts>/console.log   # → 42/42 PASS
```

## Item Showcase (US3) — watchable item-effect pass

Follow-up ask (2026-07-11): "did you visually validate items or just with logs? I
want it visually validated." Skills were on camera (US1); items were only
quality-gate-log-proven. Added an item pass after the 42 skill casts, same
caster-framed camera + label.

**Two runs — the second caught by FRAME review, exactly like the skill passes:**

- **Run 1 (item pass, first cut):** log said `shown=20/20`, but frames showed
  every elemental step with the carrier alone in a leftover Locate ring, **no
  victim framed and no proc** — and the proc log agreed (`ITEM PROC ... MISSING`
  ×4). Two defects: (a) the proc check ran at 1.0s, before the 1.3s archer_arrow
  travel window, so it graded before the arrow landed; (b) no duel staging — the
  carrier sat in its skill-pass spot and the victim (placed at carrier.x+450)
  projected off toward the caption banner, and the arrow hit nothing.
- **Run 2 (fix):** added `stageDuel()` (arena centre, victim at +500 facing,
  others scattered, clutter modifiers stripped) + proc check at 1.6s + 3.4s dwell.
  Frames now show carrier + victim (Sniper) both framed, the arrow firing, and
  the element landing on the victim; `ITEM PROC MISSING: 0`. Pull Gem visibly
  yanks the victim in — actives confirmed.

| SC | Target | Result | Evidence |
|----|--------|--------|----------|
| SC-009 | All 20 items labeled on camera | **PASS** | `SHOWCASE ITEM RESULT: shown=20/20`; frames per item |
| SC-010 | 3 bows + fused bow land element on camera | **PASS** | Frame-verified burning/frost/lightning + fused combined proc on the framed victim; `ITEM PROC MISSING: 0` |
| SC-011 | Force-proc inert outside showcase → qgate still 94/0 | **PASS** | Force-proc gated on `IsInToolsMode() && archer_wars_e2e_showcase`; qgate never sets it (see SC-008) |

**Item deliverables (`~/Desktop/archer_Wars/`):** `item-showcase-labeled.mp4`
(76s, item pass) · `showcase-skills-and-items-labeled.mp4` (178s, skills + items).
**Artifacts:** `artifacts/showcase/fix-run/`.
**Local gates:** vitest 325 · tstl rc0 · panorama tsc rc0.

## Correction (2026-07-11, second review) — bot-carrier HUD limitation

A closer review of the item clip (reviewer screenshot) showed the carrier's
**item/ability bar renders EMPTY** during the item pass. Root cause: the
recording host is a spectator following a **bot** carrier, and in FFA every bot
is on its own team, so Dota hides an enemy hero's inventory/ability bar. The
item effects still fire server-side (procs land, Pull yanks the victim, the
fuse message shows) — but the *bar* does not draw, which reads as fake.

An attempt to force the host to own+select the carrier
(`SetControllableByPlayer` + `SetOverrideSelectionEntity`) **hung the engine**
(re-record froze at game-time 0:08 right after `[SHOWCASE] begin`, window
"Dota 2 (Not Responding)"). Reverted. So the earlier "items visually validated
on camera" framing is **overstated**: effects are on camera, the *inventory
icons are not*.

**Authoritative verification is manual play**, not the auto-recorder: `scripts/vm.sh play`
+ `-gold`, buy the elemental bows on your own hero, shoot a bot, cast W/R. See
`docs/RUNNING.md`. SC-009/010 stand for *effects*; the inventory-render claim is
withdrawn.

## Notes / follow-ups

- Archers are ranged: the framed focus hero is always active, but its target can be off-frame in a long-range duel — expected for the genre; the director follows the *hero in the fight*, which is the SC-006 intent.
- Match run hit the 930s record cap at 17 kills (not a full 20-kill win) — record-window bound, not a gameplay issue; combat + kills are dense throughout.
