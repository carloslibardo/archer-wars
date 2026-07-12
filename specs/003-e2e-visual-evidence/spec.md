# Feature Specification: Trustworthy End-to-End Visual Evidence Run

**Feature Branch**: `002-skill-showcase-recording` (continues from commit `aca3f4d`)
**Created**: 2026-07-12
**Status**: Draft
**Input**: User description: "One recorded run that proves on camera, frame-verifiable, that all fixes from spec 002 actually work — two-hero skill shots (hook visibly grabs a framed victim), items appearing in a natively-rendered inventory bar on the host's own hero, elemental-bow fuse changing the visible asset, and a camera that stays centered on the focus of the action. Acceptance is frame review, never log-only claims."

## Problem

Three prior evidence deliverables for spec 002 were rejected by the reviewer, each time for the same class of failure: the **logs said pass while the frames showed nothing**. Specifically:

1. Skill clips showed the caster alone — Shadow Hook (W) and Grapple Volley (R) fired off-frame with no victim to grab.
2. Item clips showed a caption label over an **empty inventory bar**, because the camera followed a bot whose HUD the engine hides from a spectator in FFA.
3. An attempted fix (forcing the recording host to own the bot) **hung the engine**, producing zero evidence.

The reviewer's standing instruction: produce evidence where the viewer literally **sees** the skill connect between two on-screen heroes and **sees** each purchased item appear as an icon in a rendered inventory bar. Anything less fails.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Two-Hero Skill Evidence (Priority: P1)

The reviewer watches the skill reel and, for every one of the 42 class×slot casts, sees BOTH the caster and a demonstration victim inside the same frame, with the on-screen label identifying class + ability + hotkey. For directional/targeted skills — Shadow Hook (W), Grapple Volley (R), and all arrow abilities — the effect visibly **connects**: the hook's chain links the two heroes and yanks the victim toward the caster; arrows travel from caster to victim and land.

**Why this priority**: This is the exact complaint from the last three rejections ("no test literally uses W or R to show the hook effect"). Without it nothing else matters.

**Independent Test**: Extract frames from the skill segment at each cast's dwell window; every sampled cast frame must contain two heroes, and the Shadow Hook / Grapple Volley frames must show the chain/grapple connecting them.

**Acceptance Scenarios**:

1. **Given** the automated showcase run is recording, **When** SHADOW casts Hook (W), **Then** a frame within that cast's dwell window shows the chain particle linking caster and victim and/or the victim displaced toward the caster.
2. **Given** any of the 42 class×slot casts, **When** its dwell window is sampled, **Then** the caster and the demo victim are both visible in the frame and the label matches the acting class (no label/class mismatch like the prior "ASSAULT label during SHADOW" defect).
3. **Given** the run completes, **When** the coverage line is parsed, **Then** it reports 42/42 casts shown AND the frame review confirms no cast was skipped or performed off-camera.

---

### User Story 2 - Items Render in a Real Inventory Bar (Priority: P1)

The reviewer watches the item segment and sees each of the 20 catalog items purchased onto the **recording player's own hero**, whose inventory/ability bar renders natively in the HUD. Each purchase appears as an icon in the bar on camera. The three elemental bows (Phoenix Shortbow, Jötnar's Warbow, Raiju's Longbow) are bought in sequence and the viewer sees the **asset change**: three bow icons collapse into the single fused Elemental Bow icon. After the fuse, a mobility item (Burst Gem — the "flash"-type speed active) is bought and its icon appears alongside the fused bow, proving the bar updates live and the fuse did not wedge purchasing. When the carrier shoots a victim after the fuse, the elemental effect is visible on the victim (burn/frost/lightning status FX).

**Why this priority**: The empty-inventory screenshot was the trigger for the third rejection. Icon-in-bar is the reviewer's literal definition of "items appear here".

**Independent Test**: Extract frames during each item step; the inventory slot region of the HUD must show the newly purchased item's icon; the fuse step must show the icon transition (3 bows → 1 Elemental Bow).

**Acceptance Scenarios**:

1. **Given** the item pass runs on the host's own hero, **When** an item is purchased, **Then** a frame within that step's dwell shows the item's icon present in the HUD inventory bar.
2. **Given** the three elemental bows are in the bar, **When** the third is purchased, **Then** subsequent frames show the fused Elemental Bow icon replacing the three (asset change on camera).
3. **Given** the fused bow is equipped, **When** Burst Gem is purchased next, **Then** its icon appears in the bar next to the fused bow AND a following shot on the victim shows an elemental status effect on the victim.
4. **Given** the run completes, **Then** the parsed item coverage reports 20/20 with proc-missing count 0, AND frame review confirms icons rendered (log agreement alone is insufficient).

---

### User Story 3 - Centered, Followable Camera (Priority: P2)

Throughout the recording, the camera stays centered on the hero that is the focus of the current action (the engine's follow-camera behavior — the equivalent of holding the spacebar-center in a normal match). During two-hero interactions the framing keeps both actors on screen. The viewer never watches empty terrain, a parked idle hero, or action at the screen edge.

**Why this priority**: Prior rejected clips had the camera parked on empty field / the wrong hero. Centering is what makes the other evidence readable, but it is meaningless without US1/US2 content — hence P2.

**Independent Test**: Sample frames at a fixed interval across the whole recording; in ≥95% of sampled cast/step frames the focus hero sits within the central region of the frame (middle ~50% of width and height), and in two-hero steps both heroes are within frame bounds.

**Acceptance Scenarios**:

1. **Given** any cast or item step, **When** its frame is sampled, **Then** the acting/carrier hero is within the central region of the frame.
2. **Given** a targeted cast (Hook, Pull, Swap, arrows), **When** its frame is sampled, **Then** both the actor and the victim are within the frame.

---

### User Story 4 - Evidence Workflow That Cannot Lie (Priority: P2)

The maintainer (or an agent) can run one command that produces the recording, the console log, the parsed coverage verdict, AND an extracted frame set — and the written verdict is only issued after the frames are reviewed. A run whose log says "pass" but whose frames show a missing victim, an empty bar, camera drift, or a frozen game clock is a FAIL and triggers iteration, not delivery.

**Why this priority**: Every prior failure shipped because the log was trusted over the picture. The workflow must make frame review a mandatory, recorded step.

**Independent Test**: Run the pipeline once; verify it emits video + log + coverage parse + frames directory + a review document that cites specific frames for each claim.

**Acceptance Scenarios**:

1. **Given** a completed recording, **When** the evidence pipeline finishes, **Then** an artifacts directory contains the video, console log, parsed coverage output, and extracted frames at a fixed sampling rate.
2. **Given** the game hangs or the game clock freezes during recording, **When** frames are reviewed, **Then** the run is marked FAIL even if no error appears in the log.
3. **Given** all checks pass, **Then** the review document lists, per success criterion, the specific frame(s) that prove it.

---

### Edge Cases

- **Victim dies mid-pass**: a hook/volley or elemental proc could kill the demo victim; the victim must be kept alive (healed before every cast/step) or the step is invalid.
- **Victim is the host's hero and the host HUD shows the victim's bar**: during the skill pass the rendered bar belongs to the victim (host hero), not the caster — the skill pass claims must not reference the bar; only the item pass (host hero = carrier) claims bar evidence.
- **Ranged casts where the victim is placed at a distance**: the framing offset must keep both units inside the visible frame at the recording resolution; if a cast's travel exceeds the frame, the victim offset must be reduced for that cast.
- **Fuse timing**: the fused-bow icon appears only after the third bow purchase triggers the merge; the frame sample for the fuse must come after the merge event, not after the third purchase click.
- **Recording client vs. server camera fight**: if the human-side client moves the camera (mouse at screen edge on the VM), the server follow-lock must win or the drift check fails.
- **Hang regression**: any mid-game ownership/selection change on a bot hero is forbidden; if the game clock freezes the run must be detected and reported as FAIL (not silently truncated evidence).

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: The showcase MUST place a live demonstration victim in frame with the caster for every one of the 42 class×slot casts, keep it alive across the run, and orient the caster toward it so directional effects land on camera.
- **FR-002**: Shadow Hook (W) and Grapple Volley (R) MUST visibly connect with the victim on camera (chain link and/or victim displacement visible in frames).
- **FR-003**: The item pass MUST purchase all 20 catalog items onto the recording player's own hero so the HUD inventory bar renders each icon natively on camera.
- **FR-004**: The elemental-bow sequence MUST show the fuse as a visible asset change in the bar (three bow icons → one fused Elemental Bow icon), followed by one additional purchase (Burst Gem) that appears alongside it, and a post-fuse shot that lands a visible elemental status effect on the victim.
- **FR-005**: The camera MUST stay locked to the acting hero for every cast/step (server-side follow), and framing for two-hero steps MUST keep both actors in frame.
- **FR-006**: The pipeline MUST forbid the known-fatal operations: no mid-game control/selection reassignment of bot heroes; the host's hero is owned from spawn.
- **FR-007**: The recording pipeline MUST emit, per run: the video, the console log, the parsed skill coverage (42/42) and item coverage (20/20, proc-missing 0), and an extracted frame set at a fixed sampling rate.
- **FR-008**: The acceptance verdict MUST be issued only after frame review; a review document MUST cite specific frames per claim. Log-only verdicts are prohibited.
- **FR-009**: The pipeline MUST detect a hung/frozen run (game clock not advancing while wall clock advances) and report it as FAIL.
- **FR-010**: On-screen labels MUST always match the acting class/ability (regression check for the prior wrong-label defect).

### Key Entities

- **Demonstrator victim**: the recording player's own hero (owned from spawn), framed with each caster during the skill pass; kept alive; also the item-pass carrier.
- **Cast step**: one class×slot ability demonstration (42 total) with label, dwell window, and framing requirements.
- **Item step**: one catalog item purchase demonstration (20 total) with icon-in-bar requirement; elemental bows carry the extra fuse/asset-change requirement.
- **Evidence bundle**: video + console log + coverage parse + frames + review document for one run.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: 42/42 casts appear on camera with both heroes in frame and a correct label; frame-verified (not log-only).
- **SC-002**: Shadow Hook (W) and Grapple Volley (R) frames show the connection (chain/pull displacement) between caster and victim.
- **SC-003**: 20/20 items appear as icons in the rendered inventory bar of the host's hero; frame-verified.
- **SC-004**: The elemental fuse is visible as an icon transition (3 → 1) and a post-fuse Burst Gem purchase renders alongside; a post-fuse shot shows an elemental status effect on the victim.
- **SC-005**: ≥95% of sampled cast/step frames have the focus hero within the central region of the frame; zero sampled frames show empty terrain or an idle non-focus hero.
- **SC-006**: One pipeline invocation produces the complete evidence bundle without manual VM steps beyond authentication.
- **SC-007**: The review document cites at least one specific frame per success criterion; a run with any log/frame disagreement is recorded as FAIL with the disagreement noted.
- **SC-008**: Existing quality gate remains at pass=94 fail=0 and the unit test suite passes — the evidence changes must not alter gameplay behavior outside tools-mode showcase paths.

## Assumptions

- "Flash item" in the reviewer's request maps to **Burst Gem** (the catalog's speed-burst active) — there is no blink/teleport item in the catalog; the intent is "buy another item after the fuse and watch the bar change". If the reviewer meant a different item, only the item choice changes, not the requirement.
- "Asset change" evidence is defined as (a) the inventory icon transition on fuse and (b) the elemental status FX on the victim when shot post-fuse. The hero's weapon **model** does not change on bow purchase in the current game design; no such claim will be made.
- The skill-pass demo victim and the item-pass carrier are the same hero (the recording player's own hero); during the skill pass the rendered HUD bar belongs to the victim and carries no evidentiary weight.
- The recording runs on the existing remote VM pipeline; it requires cloud authentication that only the maintainer can perform interactively (currently expired — the run is blocked until re-authenticated).
- Frame review may be performed by an agent reading extracted frames; "reviewer" for acceptance remains Carlos.
- The centering measurement uses the middle ~50%×50% region of the frame as "central"; sampled at each cast/step dwell plus a fixed 1-frame-per-3-seconds sweep.
