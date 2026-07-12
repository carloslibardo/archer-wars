# Review — Trustworthy End-to-End Visual Evidence Run (spec 003)

**Status:** AWAITING RECORDING (blocked on gcloud reauth — Carlos: `! gcloud auth login`)
**Branch:** `002-skill-showcase-recording` @ (fill sha of recorded build)
**Rule:** the verdict below may only be filled AFTER reading extracted frames.
A `parse-coverage` PASS with disagreeing frames = run FAIL (logged in the ledger).

## Run ledger (every attempt, pass or fail)

| Run ts (artifacts/showcase/) | Build sha | Parse verdict | Frame verdict | Disagreement / defect |
|---|---|---|---|---|
| _(none yet)_ | | | | |

## Camera route confirmation (T015 — code read, 2026-07-12)

Both passes set the server camera lock on the acting hero before every
cast/step: `skillShowcase.ts` `perform()` → `PlayerResource.SetCameraTarget(0, hero)`
(caster) and `itemShowcase.ts` `perform()` → `PlayerResource.SetCameraTarget(0, hero)`
(carrier = host hero). Release on pass end (`SetCameraTarget(0, undefined)`).
No client camera route anywhere in the showcase path.

## Success criteria — frame citations (fill per run)

### SC-001 — 42/42 casts, two heroes in frame, correct label
Frames cited: _(pending)_

### SC-002 — Hook (W) + Grapple Volley (R) visibly connect
Frames cited: _(pending — must show chain particle linking heroes and/or victim yanked)_

### SC-003 — 20/20 item icons in the host hero's HUD bar
Frames cited: _(pending — one frame per item step with the icon visible in the bar)_

### SC-004 — Fuse asset change + post-fuse Burst Gem + element FX on victim
Frames cited: _(pending — 3-bow bar frame → fused-bow frame → fused+gem frame → victim status FX frame)_

### SC-005 — Centering ≥95% + game clock advancing
Sweep result: _(pending — N of M sampled frames with focus hero in middle 50%×50%; clock check)_

### SC-006 — One-invocation evidence bundle
Artifacts: _(pending — mp4 / console.log / coverage.md / frames/)_

### SC-007 — Verdict only after frame review
This document is that record.

### SC-008 — qgate 94/0 + vitest
Local gates 2026-07-12 (pre-recording): vitest 352 pass · tstl rc0 · panorama tsc rc0.
Diff scope: tools-gated showcase files + scripts/docs only — qgate re-run required
only if any effect file (arrowHitPipeline/abilities/items/modifiers/qualityGate) shows in `git diff main...HEAD`.
