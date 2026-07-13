# Quickstart — spec 004 (persistent elemental visuals)

## Local gates (allowed on Mac)

```bash
bunx vitest run                                   # unit tests incl. elementalVisuals + denseWindows
npx tstl --project src/vscripts/tsconfig.json     # vscripts build, rc0
npx tsc --project src/panorama/tsconfig.json      # panorama, rc0
```

## Evidence run (GCP VM — the only place the game runs)

```bash
REF=004-elemental-visuals bash scripts/vm.sh showcase
# → artifacts/showcase/<ts>/{aw-showcase.mp4, console.log, coverage.md, frames/, frames-dense/}
```

Review order (spec 003 discipline):
1. `coverage.md` Run Verdict — must be PASS (42/42 skills, 23/23 items, procs, FUSED, heartbeats).
2. Read `frames-dense/item_phoenix_shortbow/` → fire projectile + flames on victim.
3. `frames-dense/item_jotnar_warbow/` → frost projectile + frozen victim.
4. `frames-dense/item_raiju_longbow/` → lightning projectile + spark strikes.
5. `frames-dense/item_elemental_bow/` → violet fused projectile + all three status FX (forced all-proc).
6. Standard `frames/` spot-check: icons/fuse chain unchanged from spec 003.

Particle didn't render / invisible → swap that element to its fallback
(research.md R3 table), rebuild, re-run. Ledger every attempt in review.md.

## Manual play check (SC-003 fallback route)

```bash
bash scripts/vm.sh play   # leaves VM up, RDP in (docs/RUNNING.md)
# in-game: -gold, buy one bow, attack (visual), drop it (revert), die+respawn (persists)
```
