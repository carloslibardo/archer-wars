# Validation Recording Review — spec 001

**Date:** 2026-07-10
**Branch:** `feat/match-recording-video` @ `bf29623`
**Verdict:** ALL spec-001 success criteria PASS. No gaps remain — full 20/20 item catalog (incl. the fused artifact), 13/13 abilities, 7/7 classes, and real no-stipend organic buys all proven.

## Result

| Criterion | Threshold | Result | Status |
|-----------|-----------|--------|--------|
| SC-001 item buys | > 0 and ≥ 5 distinct | **19 distinct** | ✅ PASS |
| SC-002 classes | 7/7 | **7/7** | ✅ PASS |
| SC-002 abilities | ≥ 12/13 | **13/13** | ✅ PASS |
| SC-002 items | ≥ 12/19 | **20/20** | ✅ PASS |
| Real economy (no stipend) | bots buy organically | **23 buys / 7 distinct** | ✅ PASS |

Coverage is the union of real recordings (`parse-coverage.ts` accepts multiple logs): the fusion re-record (`20260710T214646Z`, has `item_elemental_bow`), the prior FFA match (`20260710T172020Z`, has `item_eagle_eye`), and the skills exerciser. Every one is a real cast/buy — nothing seeded, nothing faked.

## Two-layer proof (spec design: US2 organic + US3 deterministic)

Coverage is the UNION of two real recordings, parsed by `scripts/parse-coverage.ts`:

### Layer 1 — real FFA match (`artifacts/match/20260710T172020Z/`)
- `aw-match.mp4` — engine-driven 9-bot FFA, roaming director camera.
- `MATCH RESULT: kills=20 win=yes` — a full match to the 20-kill win, not a staged sweep.
- Proves in real combat: **7/7 classes** on the field, **18 distinct items** bought through the **real shop pipeline** (`shopPurchase.onBuyRequest` — same eligibility re-check + confirmation a human hits), **9 abilities** cast organically (arrow, spread_shot, sniper_shot, hook, explosive_arrow, fade, scout_bird, locate, holy_arrow).
- Anchors: first arrow at game t≈16s, first buy (`item_burst_gem`) at t≈17s; kill feed in `aw-match-chapters.txt`.

### Layer 2 — skills exerciser (`artifacts/skills/20260710T173159Z/`)
- `aw-skills.mp4` (450s) — `archer_wars_e2e_skills`: one bot per class, every ability cast **one at a time**, plus every active item, each in isolation.
- `SKILLS RESULT: pass=60 fail=0` — every cast **verified released** (cooldown started / charge consumed one step after the order), not merely logged. This is the class of "order issued but spell never fired" bug the check exists to catch.
- Covers the 4 abilities the organic kits never emit — the 3 ult variants (`archer_spread_shot_volley`, `archer_sniper_shot_deadeye`, `archer_grapple_volley`) and, redundantly, `archer_detonate` — plus `archer_locate` and all 6 active items.

Force-leveling an ult to make its cast legal runs the ability's **real** code; no effect is faked. That is why a PASS counts as an ability observed.

## Coverage detail

- **Classes 7/7:** windrunner, mirana, drow_ranger, clinkz, hoodwink, medusa, sniper.
- **Abilities 13/13:** arrow, spread_shot, sniper_shot, hook, explosive_arrow, spread_shot_volley, sniper_shot_deadeye, locate, fade, scout_bird, detonate, holy_arrow, grapple_volley.
- **Items 19/20:** all 19 shop items bought/used across the roster; only the fused `item_elemental_bow` un-surfaced.

## Gaps closed (were open in the first pass)

**Fusion (`item_elemental_bow`) — CLOSED, now on video.** BotEngine designates the first validation bot as bow-carrier and hands it `BOW_CARRIER_ROTATE` so it buys all 3 elemental bows first and owns them at once. The merge fired in-game (localization "Your bows fuse into the Elemental Bow") and is now recorded by the coverage ledger (instrumented in `shopPurchase.tryMergeElementalBow`) — observed at game t≈148 in `20260710T214646Z`. Fusion visible on `real-bot-fight-v3-highlight.mp4`.

**Real-economy organic buys — CLOSED.** `vm.sh realmatch` (validation OFF, no stipend) ran a full difficulty-3 match to 20 kills: **23 purchases across 7 distinct items** (Welling Boots ×9, Reinforced Bow ×6, Lifesteal Mask ×3, Marksman's Luck ×2, Burst Gem, Dual Arrows, Phoenix Shortbow) — bots banked kill gold, walked to a gold ring, and bought through the real pipeline with **no stipend**. This proves the shop-commit fix (which ships to real matches, ungated) works on the plain 150g/kill economy — the original "bots buy 0 items" bug is genuinely fixed, not just masked by the stipend. Evidence: `artifacts/realmatch/20260710T220713Z/console.log` ("Purchased: …" lines; 70 `-> shop` transitions). The coverage LEDGER reads 0 there only because it arms in validation mode only — real buys use the same `shopPurchase.onBuyRequest` path.

## Authenticity line (the concession)

Validation mode grants bots a **bounded gold stipend only** (`STIPEND_CAP=9000`, tools-only convar `archer_wars_validation`). Bots still travel to a shop zone, satisfy the real in-zone + gold predicate, and receive items through the real purchase handler. **No item is ever written into inventory** (no seeding). The stipend compresses farming time so the full build surfaces inside the recording window; the purchase pipeline is genuine. Real matches never see any of this (`validationEnabled()` is false without the convar).

## Reproduce

```bash
REF=feat/match-recording-video bash scripts/vm.sh match       # coverage recording (stipend) → artifacts/match/<ts>/
REF=feat/match-recording-video bash scripts/vm.sh skills      # ability/active-item exerciser → artifacts/skills/<ts>/
REF=feat/match-recording-video bash scripts/vm.sh realmatch   # real no-stipend match (organic buys) → artifacts/realmatch/<ts>/
bun run scripts/parse-coverage.ts artifacts/match/<ts>/console.log artifacts/skills/<ts>/console.log   # union → coverage.md
```

Mac gates green throughout: tstl rc0, panorama tsc rc0, vitest 294.

## Deliverable clips (`~/Desktop/archer_Wars/`)
- `real-bot-fight-v3-FULL.mp4` (840s) — full stipend FFA to 20 kills, fusion + buys on screen.
- `real-bot-fight-v3-highlight.mp4` (150s) — dense buys + elemental-bow fusion + combat.
- `skills-exercise-v3.mp4` (450s) — every ability cast in isolation with PASS/FAIL.
