# Coverage Ledger — Labeled Per-Class Skill Showcase (spec 002)

**Source:** `artifacts/showcase/20260711T013851Z/` (run 4, camera fix)
**Deliverable clip:** `~/Desktop/archer_Wars/skill-showcase-labeled.mp4` (112s)
**Result:** `SHOWCASE RESULT: shown=42/42` · parser: distinct cells **42/42 · PASS**

Every one of the 7 classes × 6 ability slots (Q/W/E/D/F/R = Ability1–6) was cast
on camera, caster-centred, with the on-screen caption shown below. "No gaps" =
all 42 cells ✓.

| # | Class | Hero | Q (slot0) | W (slot1) | E (slot2) | D (slot3) | F (slot4) | R (slot5) |
|---|-------|------|-----------|-----------|-----------|-----------|-----------|-----------|
| 1 | ASSAULT | windrunner | Arrow ✓ | Spread Shot ✓ | Locate ✓ | Fade ✓ | Scout Bird ✓ | Holy Arrow ✓ |
| 2 | SNIPER | mirana | Arrow ✓ | Sniper Shot ✓ | Locate ✓ | Fade ✓ | Scout Bird ✓ | Holy Arrow ✓ |
| 3 | SHADOW | drow_ranger | Arrow ✓ | **Hook ✓** | Locate ✓ | Fade ✓ | Scout Bird ✓ | **Grapple Volley ✓** |
| 4 | DEMOLITIONIST | clinkz | Arrow ✓ | Explosive Arrow ✓ | Locate ✓ | Fade ✓ | Detonate ✓ | Holy Arrow ✓ |
| 5 | RANGER | hoodwink | Arrow ✓ | Volley ✓ | Locate ✓ | Fade ✓ | Scout Bird ✓ | Holy Arrow ✓ |
| 6 | TRAPPER | medusa | Arrow ✓ | Explosive Arrow ✓ | Locate ✓ | Fade ✓ | Detonate ✓ | Grapple Volley ✓ |
| 7 | DEADEYE | sniper | Arrow ✓ | Deadeye Snipe ✓ | Locate ✓ | Fade ✓ | Scout Bird ✓ | Holy Arrow ✓ |

**Distinct abilities across the roster:** 13 (arrow, spread_shot, sniper_shot,
spread_shot_volley, sniper_shot_deadeye, hook, explosive_arrow, locate, fade,
scout_bird, detonate, holy_arrow, grapple_volley).

**Reviewer's example (spec):** SHADOW · Hook (W) and SHADOW · Grapple Volley (R)
— cells #3.W and #3.R — both shown labeled, caster-centred, in the clip
(frame-verified `SHADOW / Hook (W)` at clip ~34s).

**Verification without watching:** `bun run scripts/parse-coverage.ts artifacts/showcase/20260711T013851Z/console.log` → `Distinct class×slot cells shown: 42/42 · SC-002 all 42 cells: PASS`.
