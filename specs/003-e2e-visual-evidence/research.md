# Research — Trustworthy End-to-End Visual Evidence Run (spec 003)

All four open questions from the plan input, resolved against the codebase and
the documented VM incidents (specs/002 review.md + memory ledger). No external
research needed — every answer is grounded in code on branch
`002-skill-showcase-recording` @ `aca3f4d` or in a frame-verified prior run.

## R1 — Does the host's inventory HUD render while the camera is target-locked to another unit?

**Decision:** Yes for the item pass as designed; no code change needed for the
HUD itself, but the stale comment in `itemShowcase.ts` must be rewritten.

**Rationale:** Dota's bottom HUD shows the **selected** unit, and a seated
player's selection defaults to their own hero; `PlayerResource.SetCameraTarget`
moves only the camera, never the selection. The 2026-07-11 empty-bar defect was
NOT "camera on another unit hides my bar" — it was that the *items were on a
bot* (enemy team in FFA → HUD hides an enemy hero's inventory). Since
`aca3f4d`, the item-pass carrier IS player 0's own hero
(`e2eBots.ts` passes `demoPid = 0` as carrier), so the bar renders natively.
During the skill pass the camera locks to bot casters while the host HUD keeps
showing the host's own (victim) hero — harmless, carries no evidentiary weight.

**Risk + fallback:** If a frame check still shows an empty bar (e.g. selection
lost), the safe fallback is a Panorama-side
`Players.GetLocalPlayerPortraitUnit()` sanity print — never
`SetOverrideSelectionEntity` on a bot (engine hang, f8de6bf).

**Alternatives considered:** camera on host hero for every item step (already
the case — carrier = host hero); forcing selection (forbidden, proven hang).

## R2 — Two-hero framing: victim offset vs camera zoom

**Decision:** Keep the proven geometry: `DUEL_DISTANCE = 500` (item pass,
`stageDuel()` at arena centre) and `DUEL_OFFSET = 450` (skill pass) with the
camera server-locked on the actor. Do NOT change `dota_camera_distance`.

**Rationale:** The item-pass fix run (spec 002 run 2) frame-verified that a
500-unit gap at 1600×900 with default camera distance frames both heroes with
the victim well inside the frame. Changing camera distance is an unproven
variable on the tools host (the client-side camera route already failed once);
the geometry that already produced two-hero frames is the lowest-risk path.

**Gap being fixed instead:** the SKILL pass lacks the item pass's staging
hygiene — no clutter-modifier strip (persistent Locate rings), no scatter of
non-acting bots. Port the `stageDuel` treatment (strip `CLUTTER_MODIFIERS` on
caster+victim; keep victim parked at +450 and `FaceTowards`) into
`skillShowcase.perform()`.

**Alternatives considered:** midpoint look-at (needs the client camera route —
disproven on tools host); `dota_camera_distance` widening (unproven, and
default already suffices at 450–500).

## R3 — Fuse icon transition + post-fuse Burst Gem purchase

**Decision:** Restructure the first five item steps into a **no-clear fuse
chain**: Phoenix → Jötnar → Raiju (icons accumulate, 3 visible) → fuse step
(components already held; call `fuseElementalBowsForShowcase`; print
`[SHOWCASE] ITEM FUSED`) → Burst Gem (bought WITHOUT clearing, icon renders
beside the fused bow). All remaining steps keep today's clear-before-step
isolation.

**Rationale (defect found in current code):** `itemShowcase.perform()` calls
`clearShowcaseItems()` before EVERY step, so the bar can never show the 3-bow
state or the fused-bow+BurstGem state; and the `merge` step re-adds the three
components and fuses in the same tick, so the 3→1 icon transition never has a
frame to land on. Spec FR-004 is unsatisfiable without this restructure.
Mechanically: add a `keepInventory?: true` flag to `ItemShowcaseEntry` for the
five chain entries, make `merge` consume the already-held components (fallback:
add any missing component first), and reorder `ITEM_SHOWCASE` so
`item_burst_gem` follows `item_elemental_bow` directly.

**Timing:** fuse is synchronous inside `fuseElementalBowsForShowcase`, so the
fused icon exists for the step's whole 3.4 s dwell; the 3-bow state gets ≥
one full dwell (the Raiju step) before the fuse step. Frame sampling at 1 fps
guarantees ≥3 frames per state.

**Alternatives considered:** separate "fuse cinematic" pass (more code, same
evidence); relying on the shop-purchase auto-fuse path (needs real shop
interaction + gold flow — the direct-grant + explicit-fuse route is the one
already proven in qgate).

## R4 — Hang detection: game clock vs wall clock

**Decision:** Two independent detectors, both cheap:
1. **Server heartbeat log line** — `[SHOWCASE] HEARTBEAT t=<GameTime>` every
   5 s for the duration of the showcase (a `Timers` loop started in
   `SkillShowcase.start()`, stopped after the item pass's final done marker).
   `parse-coverage.ts` gains a check: heartbeats must be present, strictly
   increasing, and span from `begin` to `done`; a gap > 15 s of game time OR a
   log that ends without `done` ⇒ verdict `HANG` (exit non-zero).
2. **Frame-side confirmation** — the existing frame review reads the in-game
   clock in extracted frames; a frozen clock across ≥3 consecutive sampled
   frames confirms the hang visually (this is exactly how the f8de6bf hang was
   caught; now it's a codified step, not luck).

**Rationale:** the July-11 hang produced a log containing only
`[SHOWCASE] begin` and **no script error** — the absence of expected future
lines is the only log-side signal, so the parser must treat "log stopped
early" as FAIL, and the frames arbitrate. Wall-clock is implicit: the recorder
runs a fixed 470 s capture, so "game time stopped advancing while the video
kept recording" is directly visible.

**Alternatives considered:** VM-side watchdog killing dota on freeze (extra
moving part; recording already has a fixed kill timer, detection is what was
missing, not termination).

## R5 (implicit) — Camera centering measurement + "space key" behavior

**Decision:** `SetCameraTarget` IS the engine's follow-center (equivalent of
holding spacebar on your own hero) — it recenters continuously on the target
unit, satisfying SC-005 by construction; measurement stays in frame review
(focus hero inside middle 50%×50% region, 1 frame / 3 s sweep + per-step
samples). Document the spacebar/follow behavior for manual play in
`docs/RUNNING.md`.

**Note for reviewer expectation:** while `SetCameraTarget` is active the VM's
idle mouse cannot drag the camera (server lock wins — verified across the
spec-002 runs where labels cycled with the camera glued to the caster).
