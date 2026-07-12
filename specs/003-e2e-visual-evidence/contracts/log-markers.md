# Contract — console.log markers (parser + reviewer interface)

The VM recorder, `scripts/parse-coverage.ts`, and the frame reviewer all key off
these exact lines in `game/dota/console.log`. Changing any string is a breaking
change to the pipeline; update parser + this contract in the same commit.

## Existing (spec 002 — unchanged)
| Marker | Emitter | Meaning |
|---|---|---|
| `[SHOWCASE] begin — <N> class×slot casts across <C> class(es)` | skillShowcase.start | skill pass started |
| `[SHOWCASE] SHOWN <unit> slot<i> <ability> (<CLASS> · <Ability> <Hotkey>)` | skillShowcase.perform | one cast performed |
| `[SHOWCASE] COVERAGE shown=<n>/<total>` | skillShowcase.tick | skill pass summary (must be 42/42) |
| `[SHOWCASE] skills done` | skillShowcase.tick | hand-off to item pass |
| `[SHOWCASE] item begin — <N> item(s)` | itemShowcase.start | item pass started |
| `[SHOWCASE] ITEM SHOWN <item> (<NAME> · <effect>)` | itemShowcase.perform | one item step performed |
| `[SHOWCASE] ITEM PROC <item> landed (<modifier>)` / `... MISSING (<modifier>)` | scheduleProcCheck | proc verification (MISSING count must be 0) |
| `[SHOWCASE] ITEM COVERAGE shown=<n>/<total>` | itemShowcase.tick | item summary (must be 20/20) |
| `[SHOWCASE] item done` + `[SHOWCASE] done` | itemShowcase.tick | final markers; recorder result-file trigger |

## New (spec 003)
| Marker | Emitter | Parser rule |
|---|---|---|
| `[SHOWCASE] HEARTBEAT t=<gameTime>` | 5 s Timers loop, skill-pass start → final done | present; strictly increasing; gap ≤ 15 s; absence after `begin` with no `done` ⇒ verdict `HANG` |
| `[SHOWCASE] ITEM FUSED` | itemShowcase merge step on successful fuse | must appear exactly once, before the burst-gem `ITEM SHOWN` line |

## Verdicts (parse-coverage.ts exit contract)
- `PASS` (exit 0): all rules above satisfied.
- `FAIL` (exit 1): coverage/proc/fuse rule violated — reasons listed.
- `HANG` (exit 2): heartbeat rule violated / log truncated before `done`.

Frame review overrides any `PASS`: log/frame disagreement ⇒ run FAIL (recorded
in specs/003-e2e-visual-evidence/review.md with the disagreeing frames named).
