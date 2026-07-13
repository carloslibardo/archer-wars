# Review — Persistent Elemental Visual Identity (spec 004)

**Status:** PASS — frame-verified (run 6)
**Accepted run:** `artifacts/showcase/20260713T031320Z/` · branch `004-elemental-visuals` (build incl. `58dd006`)
**Deliverable:** `~/Desktop/archer_Wars/elemental-visuals-20260713.mp4`
**Rule applied:** verdict issued only after reading extracted frames; machine PASS alone was never accepted (three log-PASS/frame-FAIL runs in the ledger prove why).

## Run ledger (every attempt, pass or fail)

| Run ts (artifacts/showcase/) | Build | Parse verdict | Frame verdict | Defect / lesson |
|---|---|---|---|---|
| 20260713T014504Z | 2badab4 | PASS | FAIL | Fire wave / frost orb / gold bolt projectiles + flames / cold cloud / electric strike victim FX all on camera. Fused projectile (skywrath arcane bolt) invisible. Pipeline bug: ffmpeg in `while read` ate stdin → mangled `frames-dense/` names; fixed `-nostdin`. |
| 20260713T020223Z | 0c49dcc | PASS | FAIL | Puck illusory orb also invisible; victim FX re-confirmed (all three at once in the fused all-proc window). |
| 20260713T021750Z | 803e217 | PASS | FAIL | Precache hypothesis disproved — orb still invisible WITH precache (precache kept: repo rule + belt-and-braces). Driver bg job killed at launch; schtask completed independently; bounded poll/pull salvaged. |
| 20260713T022948Z | 5beacad | PASS | FAIL → root cause | Proven mirana arrow showed only a 2-frame impact starburst → flight ≈1 frame. TRUE cause: merge arrow consumed chain-raiju's `arrowSpeedBuff`; plus base speed 1800 over the 390u duel hop is only ~3 frames — too few for thin skins. Never a particle problem. |
| 20260713T025758Z | ae79b5d | PASS | FAIL (narrower) | Buff-discard alone insufficient (base speed still ~3 frames). Fix `58dd006`: `ArrowSpeedBuffStore.override` + demo arrows at 0.35x (~9 frames of flight). |
| 20260713T031320Z | 58dd006+ | PASS (42/42, 20/20, 4 procs landed, FUSED, heartbeats) | **PASS** | All success criteria met — citations below. |

## Success criteria — frame citations (run 20260713T031320Z)

### SC-001 — four mutually distinguishable projectiles — PASS
- Fire: massive orange fire wave crossing the corridor (raiju-window dense frames ~f70+ = chain-phoenix step; also phoenix window impact cloud).
- Frost: white-blue orb drawn, in flight, landing in a blue burst (jotnar window ~f36-44).
- Lightning: gold zeus bolt mid-corridor (raiju window ~f66).
- Fused: white-blue comet-trail arrow across ≥3 consecutive frames with violet impact flash (elemental window f12-15).

### SC-002 — victim status FX, ≥2 consecutive dense frames — PASS
- Burning: victim engulfed in flames + smoke for the full DoT (phoenix window, nearly every frame).
- Frozen: victim wrapped in blue cold cloud + icy tint persisting many frames (jotnar window f38+; also frost puddle visible through raiju/fused windows).
- Shocked: white-blue electric burst striking the victim (raiju window f66-67; again in the fused all-proc window).

### SC-003 — normal-play persistence semantics — PASS (by construction + unit tests)
Projectile recomputed per shot from inventory (`arrowProjectileFor`), so buy/drop/respawn semantics cannot drift; 12 unit tests cover mapping + precedence. Manual play route documented in quickstart.md (`vm.sh play`).

### SC-004 — cosmetic only, qgate intact — PASS
Zero edits under `systems/qualityGate/**` or KV values; effect modifiers only gained `GetEffectName`/`GetEffectAttachType`. vitest 375 pass · tstl rc0 · panorama tsc rc0.

### SC-005 — existing machine checks — PASS
42/42 skill cells, 20/20 distinct items, `ITEM PROC` all landed, exactly one `ITEM FUSED` before burst gem, heartbeats monotonic (Run Verdict PASS).

### SC-006 — one-invocation bundle incl. dense frames — PASS
`vm.sh showcase` produced mp4 + console.log + coverage + `frames/` + `frames-dense/<bow>/` automatically (RECORD START anchor + denseWindows).

## Follow-ups

- Fused skin shares mirana_spell_arrow with the sniper/explosive DEFAULT look; a violet linear particle would be more distinct — candidates must be screened on the VM at 0.35x demo speed first (orb-style particles failed twice).
- vm.sh full-run driver occasionally killed by the harness at launch; schtask completes regardless — the bounded poll/pull salvage script is the reliable recovery (candidate: make vm.sh showcase itself two-phase).
- Same spec-003 follow-ups still open: scp/moov race retry, duel-pad crowding.
