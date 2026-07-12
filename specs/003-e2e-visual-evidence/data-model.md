# Data Model — spec 003 (no persistence; in-memory + artifact shapes)

## CastStep (skill pass — existing `ShowcaseStep`, unchanged)
- `playerId` — acting bot caster
- `abilityName`, `slotIndex`, `label {className, abilityName, hotkey}`
- Framing invariant: demo victim (host hero, player 0) parked at +450, alive,
  caster faces it; clutter modifiers stripped from both (NEW).

## ItemShowcaseEntry (`lib/showcaseLabels.ts` — MODIFIED)
- `internalName`, `className`, `effectName`
- `kind`: `proc | merge | active-unit | active-self | active-ground | counter | stat`
- `procModifier?`, `primeSpecial?`
- **NEW** `keepInventory?: true` — step does NOT clear the carrier's bar first.
  Set on exactly: phoenix_shortbow, jotnar_warbow, raiju_longbow,
  elemental_bow (merge), burst_gem. Catalog order invariant:
  `index(item_burst_gem) === index(item_elemental_bow) + 1`. Total entries: 20.

## Heartbeat (console-log record)
- `[SHOWCASE] HEARTBEAT t=<gameTime>` every 5 s from skill-pass start to final
  done marker. Parser invariants: present, strictly increasing, max gap ≤ 15 s
  game time, last heartbeat precedes `[SHOWCASE] done`.

## EvidenceBundle (artifacts/showcase/<ts>/)
- `aw-showcase.mp4` — 470 s capture
- `console.log` — full condebug log
- `frames/` — 1 frame / 3 s (`fps=1/3`), zero-padded names
- coverage verdict — parse-coverage.ts stdout (PASS | FAIL | HANG + reasons)
- `review.md` (in specs/003-e2e-visual-evidence/) — per-SC frame citations;
  FAIL runs recorded with the disagreement noted.

## State transitions (run verdict)
```
RECORDED → parse-coverage PASS → frame review PASS → EVIDENCE ACCEPTED
         → parse-coverage FAIL/HANG ────────────────→ ITERATE (fix, re-record)
         → parse PASS but frame review FAIL ────────→ ITERATE (log/frame disagreement logged)
```
