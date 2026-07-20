# Star-POV Showcase v2 — Design

**Date:** 2026-07-14
**Status:** Approved (user picked "bot pilots YOUR hero" POV and "buff star + cap foes" win rig)
**Supersedes:** the recording half of `2026-07-14-shadow-pov-showcase-match-design.md`
(its follow-camera recording shipped a static, unwatchable video — post-mortem below).

## Post-mortem of v1 (why this spec exists)

Frame review of the delivered `showmatch/20260714T123626Z` video and the older
`realmatch/20260710T220713Z` video shows the SAME defect: the camera never moved
from its initial position for the whole match (v1 parked on player 0's idle hero
at spawn; realmatch parked on map center). Three distinct failures:

1. **Match camera has never worked.** Both mechanisms are dead in match context:
   server `PlayerResource.SetCameraTarget` (already known-dead per the 2026-07-09
   note in `cameraDirector.ts`) AND the panorama net-table pan
   (`GameUI.SetCameraPositionFromLateralLookAtPosition`) — the latter silently,
   with zero script errors and both panorama scripts logging "loaded". The
   qualityGate demo camera that WAS frame-verified (2026-07-11) runs in a
   different context (no director, no competing camera writers). Root cause of
   the pan failure is still unknown — fixing it is explicitly OUT of this spec
   (separate debug spec if roam-style videos are wanted later).
2. **The "star" lost.** Diffmix made Drow `unfair`, but a `hard` foe (player 8)
   won 20–4. Difficulty tier alone does not guarantee dominance — proven
   empirically.
3. **Wrong POV concept.** The recording client (player 0) sat as an idle human
   seat — "unnamed 0/20", own windrunner doing nothing — which is exactly what
   the static camera showed. The user wants the video to read as "YOU are the
   star and you win".
4. **Verification gap (process).** v1 was reported delivered after checking
   logs (kills/win/no errors) and misreading two frames. Frame review with
   explicit pass criteria is now a mandatory delivery gate (see Testing).

## Goal

A VM-recorded 20-kill FFA where **player 0's own hero** is the Shadow archer
(Drow), piloted by the strongest bot, always centered on screen via the
engine-native locked camera, with the star's real HUD (K/D/A, items, abilities,
gold) telling the story — and the star wins.

## Non-goals

- Fixing the roaming/follow director camera (separate spec; code stays as-is).
- Any change to normal play: every knob is tools-mode + convar-gated, default off.

## Components

### A. Star mode — convar `archer_wars_e2e_star` (default `0`)

Registered in `GameMode.ts`, tools-mode only. When `1`:

- **Class:** `e2eBots` forces player 0's class to Shadow via the existing
  `ClassSelect.forcePickForTest(0, ALLOWED_ARCHER_HEROES[2])` (Drow) — same
  lock+swap semantics as a human pick, deterministic regardless of launch
  default hero. Runs before `dismissOverlayForHumansForTest` so the overlay
  dismissal sees the already-locked class.
- **Drive:** `botsToDrive()` keeps its "never drive humans" rule for every seat
  EXCEPT player 0 in star mode — player 0 joins the engine roster. `heroForPlayer`
  already resolves human heroes (selected-hero path), and `GameMode` kill credit
  is owner-based, so kills/win for player 0 need no changes.
- **Difficulty:** star plays `unfair`; the per-bot map (existing `perBotDifficulty`
  mechanism from v1) assigns foes from `STAR_FOE_TIERS`:
  **3 easy · 3 medium · 3 hard** — no `unfair` rivals (failure 2). Pure
  `starTierForBot(isStar, foeIndex)` in `difficulty.ts`, vitest-covered.
  Star mode and v1's `diffmix` are mutually exclusive in practice (the script
  sets only one); if both are on, star mode wins (checked first).

### B. Star combat edge — `lib/arrowHitPipeline.ts`

Hidden, video-natural dominance (DESIGN-FRESH, tools+convar gated):

- Pure helper `starAdjustedDamage(damage, attackerIsStar, targetIsStar)`:
  ×1.25 when the star is the attacker, ×0.85 when the star is the target
  (both can never apply at once — the pipeline never resolves self-hits).
- `resolveArrowHit` applies it right before `ApplyDamage`, resolving
  attacker/target player IDs via `GetPlayerOwnerID()` against the star id
  (player 0) only when the convar is on. Ults bypass the pipeline (existing
  rule) and stay unbuffed — acceptable, most damage is arrows.

### C. Camera — engine-native lock

`vm-showcase-match.ps1` launches with **`+dota_camera_lock 1`** and drops the
v1 `+archer_wars_e2e_follow` / `+archer_wars_e2e_diffmix` / director args
(the director stays off — its camera is broken and it would fight the lock).
The locked camera keeps player 0's hero centered always, including deaths
(camera sits on the corpse until respawn — authentic POV). No custom camera
code in the loop.

### D. Recording run — `scripts/vm-showcase-match.ps1` (updated in place)

Same proven skeleton (validation mode for gold stipend + deterministic
classes, kills 20, full-`LoadSeconds` wait so ffmpeg's `-t` self-finalizes,
`MATCH DONE` sentinel, chapters file). Changes:

- Launch args: `+archer_wars_e2e_star 1 +dota_camera_lock 1` (replacing
  follow/diffmix/director).
- Result scan section becomes `--- STAR ---`: bot-added lines (star = player 0
  unfair), star kill credits, and a `STAR RESULT: win=yes|no` line derived from
  whether `[E2E] WIN player 0` appears. A star loss is a FAILED run even if the
  match completed.
- `vm.sh showmatch` unchanged (already parameterized).

## Testing

- **Unit (Mac):** `starTierForBot` (star → unfair; 3/3/3 foe spread; wrap),
  `starAdjustedDamage` (attacker boost, target shield, off = identity),
  `botsToDrive` star-mode inclusion of player 0 (pure roster logic if
  extractable; otherwise engine-side, covered by the VM run log).
- **VM:** the recording itself, with the **mandatory frame-review delivery
  gate**: extract ≥6 frames spread across the video and confirm ALL of —
  (a) the Drow hero centered in frame at multiple timestamps (camera moved),
  (b) HUD K/D/A for player 0 increasing over time,
  (c) items appearing in player 0's HUD inventory,
  (d) win screen with player 0 as winner (`[E2E] WIN player 0` in log).
  Any miss = run FAILED, do not deliver.

## Risks

- `dota_camera_lock` behavior on the tools host is unverified — mitigated by
  the frame gate: the first run doubles as the probe, and the failure mode
  (static camera) is exactly what the gate catches.
- Star buff too weak → star can still lose to a hard bot. Frame/log gate
  catches it; next knob is raising the boost or capping foes at medium.
- Driving a human seat's hero is a first — `heroForPlayer` handles humans and
  the executor issues orders on the hero entity, but any human-only engine
  quirk (e.g. order filters) surfaces in the VM run log.

## Implementation ledger

**Code (2026-07-14).** All tasks on `004-elemental-visuals`, 405 vitest pass,
build clean: `starTierForBot`/`STAR_FOE_TIERS`, `lib/starBoost.ts` +
pipeline wiring, `archer_wars_e2e_star` convar, e2eBots star mode (class
force, roster inclusion, star map, probe), showmatch script (camera lock,
STAR RESULT gate).

**Run 2 (`172643Z`, FAIL).** Star mode engaged (player 0 Drow unfair, foes
capped, camera lock centered on the hero) but the star scored 0 kills: it
could CAST (locate cooldown ticked on the HUD) yet never moved — ring slot 0
(due east, radius 3800) is a sealed tree pocket with no GridNav path out.
Fix: `fallbackRadii` — every spawn slot steps inward 400u until
`GridNav.CanFindPath(slot → center)` passes (spawns AND respawns), plus a
10s `[STAR]` pos/level/gold probe.

**Run 3 (`175546Z`, FAIL but mechanics proven).** Probe shows 5 of 10 slots
fell back to radius 3400. Star roamed the whole map, shopped, hit 11 kills
(2nd) — but the hard windrunner (player 7) reached 20 first. Frames: star
centered, K/D/A rising, items filling, kill banners with its name. Fix:
star edge ×1.5/×0.7 (from ×1.25/×0.85) and foes 4 easy/4 med/1 hard.

**Run 4 (`181958Z`, DELIVERED).** `[E2E] WIN player 0 team 2 reached 20
kills` at 580s — STAR RESULT: win=yes, standings 20/9/7/3/3/1, star K/D/A
20/1/8. mp4 930s/244MB ffprobe-clean, 0 script errors. Frame gate PASS:
camera tracks the star across the arena, HUD kills rise 6→16→20, inventory
fills to the fused Elemental Bow (fusion message on camera), ends on the
star's own "Radiant Victory" screen.
Artifact: `artifacts/showmatch/20260714T181958Z/aw-match.mp4` (gitignored, local).
