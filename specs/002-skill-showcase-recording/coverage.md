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

---

## Item Coverage Ledger — Watchable Item-Effect Pass (spec 002 US3)

**Source:** `artifacts/showcase/fix-run/` (item duel-staging fix run, 2026-07-11 14:44Z)
**Deliverables:** `~/Desktop/archer_Wars/item-showcase-labeled.mp4` (76s, item pass only) · `showcase-skills-and-items-labeled.mp4` (178s, skills + items)
**Result:** `SHOWCASE ITEM RESULT: shown=20/20` · `SHOWCASE ITEM PROC MISSING: 0`

All 19 catalog items + the fused Elemental Bow (20) shown labeled, caster-framed,
on camera. Elemental bows lead (the reviewer's headline ask); each fires an arrow
that lands its element on a live framed victim (Sniper), proc-verified 0 MISSING.

| # | Item | Label | Effect shown |
|---|------|-------|--------------|
| 1 | Phoenix Shortbow | PHOENIX SHORTBOW · Burning Arrow | **burning arrow lands** (modifier_burning_arrow) ✓ |
| 2 | Jötnar's Warbow | JÖTNAR'S WARBOW · Frost Arrow | **frost arrow lands** (modifier_frost_arrow) ✓ |
| 3 | Raiju's Longbow | RAIJU'S LONGBOW · Lightning Arrow | **lightning arrow lands** (modifier_lightning_arrow) ✓ |
| 4 | Elemental Bow (fused) | ELEMENTAL BOW · Elemental Arrow (fused) | **3-bow fuse + combined proc** ✓ |
| 5 | Pull Gem | PULL GEM · Pull | victim visibly yanked to carrier ✓ |
| 6 | Swap Gem | SWAP GEM · Swap Location | active cast ✓ |
| 7 | Burst Gem | BURST GEM · Burst Speed | active cast ✓ |
| 8 | Sacrificial Gem | SACRIFICIAL GEM · Blood Shield | active cast ✓ |
| 9 | Vision Gem | VISION GEM · Improved Sight | active cast ✓ |
| 10 | Archer Ward | ARCHER WARD · Vision Ward | ward placed ✓ |
| 11 | Dual Arrows | DUAL ARROWS · Double Shot (every 4th) | counter primed + fired ✓ |
| 12 | Astral Compass | ASTRAL COMPASS · Starfall (every 3rd) | counter primed + fired ✓ |
| 13–20 | Reinforced Bow, Marksman's Luck, Lifesteal Mask, Mana Siphon, Elven/Welling/Enchanted Boots, Eagle Eye | `<ITEM> · <stat>` | pure-stat — equipped + labelled honestly (no particle; effect proven in quality gate) |

**Elemental-bow proof (reviewer's ask):** frame-verified in `item-showcase-labeled.mp4`
— PHOENIX SHORTBOW · Burning Arrow (~4s), JÖTNAR'S WARBOW · Frost Arrow (~8s),
RAIJU'S LONGBOW · Lightning Arrow (~11s), ELEMENTAL BOW · Elemental Arrow fused
(~14s) — each with carrier + live victim framed and the element landing on the
victim. Proc log: 0 MISSING (all 4 modifiers landed).

**Verification without watching:** `bun run scripts/parse-coverage.ts artifacts/showcase/fix-run/console.log`
→ `Distinct items shown on camera: 20/20 · Proc landing: PASS`.
