# Quickstart — spec 003 evidence run

## 0. Unblock (Carlos, one time)
gcloud creds expired. In the Claude session prompt type:
```
! gcloud auth login
```
(account: <author-email>)

## 1. Local gates (Mac-allowed commands only)
```bash
bunx vitest run                                   # all unit tests
npx tstl --project src/vscripts/tsconfig.json     # rc 0
npx tsc --project src/panorama/tsconfig.json      # rc 0
```

## 2. Record on VM
```bash
REF=002-skill-showcase-recording bash scripts/vm.sh showcase
# bg job may die early — the VM schtask keeps running. Poll + pull with the
# bounded 2-job recipe (fresh tunnel port 2223, pkill stale tunnels first).
```
Artifacts land in `artifacts/showcase/<ts>/`: `aw-showcase.mp4`, `console.log`.

## 3. Machine verification
```bash
bun run scripts/parse-coverage.ts artifacts/showcase/<ts>/console.log
# PASS required: 42/42 skills, 20/20 items, PROC MISSING 0, ITEM FUSED,
# heartbeats monotonic → else FAIL/HANG, fix + re-record.
```

## 4. Frame extraction + review (the acceptance gate)
```bash
bash scripts/extract-frames.sh artifacts/showcase/<ts>/aw-showcase.mp4
# → artifacts/showcase/<ts>/frames/ (1 frame / 3 s)
```
Read the frames. Record verdict per SC in
`specs/003-e2e-visual-evidence/review.md`, citing frame filenames:
- Hook (W) / Grapple Volley (R): chain links the two heroes / victim yanked.
- Every cast window: two heroes in frame + label matches class.
- Every item step: icon visible in the HUD inventory bar.
- Fuse: 3 bow icons → 1 Elemental Bow icon → Burst Gem beside it → element FX
  on the victim after the post-fuse shot.
- Sweep: focus hero centered (middle 50%×50%) in ≥95% samples; game clock
  advancing in every sample.

Log says PASS but frames disagree ⇒ run is FAIL. No exceptions.

## 5. Wrap
Stop VM (`bash scripts/vm.sh stop`). On PASS: deliver mp4 + review.md, open PR
(new one — PR #15 predates `aca3f4d`), update spec-002 correction section.
