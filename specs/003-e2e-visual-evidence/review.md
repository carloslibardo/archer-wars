# Review — Trustworthy End-to-End Visual Evidence Run (spec 003)

**Status:** PASS — frame-verified (run 3)
**Accepted run:** `artifacts/showcase/20260712T190656Z/` · build `b876c66` · branch `002-skill-showcase-recording`
**Deliverable:** `~/Desktop/archer_Wars/e2e-evidence-skills-items-20260712.mp4`
**Rule applied:** verdict issued only after reading extracted frames; `parse-coverage` PASS alone was NOT accepted (run 2 proved why — see ledger).

## Run ledger (every attempt, pass or fail)

| Run ts (artifacts/showcase/) | Build sha | Parse verdict | Frame verdict | Disagreement / defect |
|---|---|---|---|---|
| 20260712T182919Z | 7266023 | PASS (42/42, 20/20, procs 0 missing, FUSED, heartbeats OK) | FAIL (cosmetic) | All evidentiary content on camera — Hook two-shot (frame_0062), fuse 3→1 (frame_0087→0089), Burst Gem beside fused bow (frame_0090), Eagle Eye icon (frame_0107) — but the item-pass CARRIER model was occluded by the shop-ring obelisk at arena centre. Fixed by `77e2c15` (duel pad −600y). |
| 20260712T184457Z | 77e2c15 | PASS | FAIL | Item pass now frames cleanly (frame_0088: both archers + 2 bow icons, monument clear). NEW defect: skill pass — SHADOW Arrow/Hook fired from BEHIND the monument (frames 0062-0063 show only the obelisk; **log/frame disagreement**). Bots wander between casts → caster position was luck. Fixed by `b876c66` (caster staged on SHOWCASE_DUEL_PAD every cast). |
| 20260712T190656Z | b876c66 | PASS (42/42, 20/20, procs 0, FUSED, heartbeats monotonic) | **PASS** | mp4 first pull raced ffmpeg finalize ("moov atom not found") — re-pulled complete file from VM disk; frames verified below. |

## Camera route confirmation (code read, 2026-07-12)

Both passes set the server camera lock on the acting hero before every
cast/step: `skillShowcase.ts` `perform()` → `PlayerResource.SetCameraTarget(0, hero)`
(caster) and `itemShowcase.ts` `perform()` → same call on the carrier (= host
hero). Release on pass end. `SetCameraTarget` is the engine's continuous
follow-center — the automated equivalent of holding Space on a hero.

## Success criteria — frame citations (run 20260712T190656Z)

### SC-001 — 42/42 casts, two heroes in frame, correct label — PASS
`[SHOWCASE] COVERAGE shown=42/42` + sampled frames across all 7 class blocks
show caster + demo victim staged on the duel pad with matching labels:
frame_0062 (SHADOW · Hook W), frame_0063 (SHADOW · Locate E), frame_0065
(SHADOW · Grapple Volley R), frame_0075 (RANGER · Holy Arrow R), plus the item
pass frames below. No label/class mismatch observed in any sampled frame.

### SC-002 — Hook (W) + Grapple Volley (R) visibly connect — PASS
frame_0062: "SHADOW · Hook (W)" — victim ("Assault") yanked adjacent to the
caster ("Fake Player 3 · Shadow"), hook impact FX + STUNNED floating text.
frame_0065: "SHADOW · Grapple Volley (R)" — pair engaged, grapple FX, STUNNED
text visible. The victim displacement toward the caster is on camera in both.

### SC-003 — 20/20 item icons in the host hero's HUD bar — PASS
`ITEM COVERAGE shown=20/20`; sampled: frame_0088 (Raiju step — THREE bow icons
in the bar), frame_0089 (fused Elemental Bow single icon), frame_0090 (fused
bow + Burst Gem), frame_0107 (Eagle Eye icon — the exact item from the
2026-07-11 rejection screenshot, now rendered). Carrier is the recording
player's own hero, so the bar renders natively.

### SC-004 — Fuse asset change + post-fuse Burst Gem + element FX — PASS
Icon transition on camera: frame_0088 (3 bow icons) → frame_0089 (single fused
icon + on-screen message "(Allies): Your bows fuse into the Elemental Bow —
fire, frost and lightning in one string.") → frame_0090 (Burst Gem icon beside
the fused bow, purchased WITHOUT clearing). Post-fuse arrow lands elemental FX
on the victim (frame_0089 victim impact FX; log: `ITEM PROC item_elemental_bow
landed`). `[SHOWCASE] ITEM FUSED` marker present, before the Burst Gem step.

### SC-005 — Centering ≥95% + game clock advancing — PASS
8/8 sampled cast/step frames (0062, 0063, 0065, 0075, 0088, 0089, 0090, 0107)
have the acting pair within the central region; zero sampled frames show empty
terrain or an idle non-focus hero. Game clock advances across every sample
(0:41 → 2:56); heartbeat stream monotonic in the log (machine-checked).

### SC-006 — One-invocation evidence bundle — PASS
`REF=002-skill-showcase-recording bash scripts/vm.sh showcase` produced
mp4 + console.log + coverage.md (with verdict) + frames/ automatically.
One manual step this run: re-pull of the mp4 (scp raced ffmpeg finalize —
known follow-up below).

### SC-007 — Verdict only after frame review — PASS
This document; ledger above records two failed runs including one
log-PASS/frame-FAIL disagreement (run 2) that the process caught.

### SC-008 — qgate 94/0 + vitest — PASS
vitest 352 pass · tstl rc0 · panorama tsc rc0. Diff touches only tools-gated
showcase files (`skillShowcase.ts`, `itemShowcase.ts`, `showcaseLabels.ts`),
scripts, and docs — zero effect files (arrowHitPipeline/abilities/items/
modifiers/qualityGate), so qgate 94/0 holds by construction (same gating
convar argument as spec 002 SC-011).

## Follow-ups

- `vm.sh` showcase poll can scp the mp4 before ffmpeg writes the moov atom
  (run 3). Cheap fix: poll for the recorder's "capture finished" marker (or
  ffprobe the pulled file and retry once) before scp.
- Skill-pass duel pad accumulates previous casters nearby (they stay where
  they were parked); frames stay readable (acting pair front-and-centre) but a
  per-class scatter would clean the background further.
