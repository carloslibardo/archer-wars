# Feature Specification: Labeled Per-Class Skill Showcase + Fixed Match Director Camera

**Feature Branch**: `002-skill-showcase-recording`
**Created**: 2026-07-10
**Status**: Draft
**Input**: User description: "Archer Wars — watchable, labeled per-class skill showcase recording + fixed FFA match director camera. Existing proof is log-only (qgate pass=94) plus broken footage: the qgate cinematic camera follows each cast but frames the VICTIM dummy with the caster small at screen edge and has ZERO on-screen labels; the headline real-bot-fight-FULL.mp4 director camera PARKS on an idle spectator hero while the real fight is off-screen. Deliver a watchable, labeled per-class showcase and fix the match director camera."

## Context

Archer Wars has 7 playable classes (hero kits), 13 distinct abilities, and 20 shop items. A prior effort (spec 001) proved every class/skill/item works **at the log level** — the quality gate reports `pass=94 fail=0`, asserting each ability's effect landed (damage dealt, victim pulled, modifier applied). That proof is correct but **unwatchable**: it is a text log, not something a person can see.

The two video artifacts that were supposed to be the watchable proof both fail as proof:

1. **The quality-gate cinematic** (`aw-qgate.mp4`) locks the camera on each cast, but frames the *victim dummy* dead-center with the *casting archer* small at the screen edge, and carries **no on-screen text** identifying which class or ability is firing. A viewer sees generic archer combat and cannot tell "this is Shadow's Hook (W)" from "this is the ult (R)".
2. **The FFA match recording** (`real-bot-fight-FULL.mp4`) uses a roaming "director" camera that **parks on an idle spectator hero** (K/D/A 0/0/0) while the actual fight happens off-screen (a bot at 18/20 kills is nowhere in frame).

The reviewer's verdict on both: "useless — nothing about skills really being used and working as expected for each class (e.g. Hook W and R) was shown."

**The 7-class × 6-slot ability matrix** (source: `game/scripts/npc/npc_heroes_custom.txt`, hotkeys Q/W/E/D/F/R = Ability1–6):

| # | Class (hero) | Q (A1) | W (A2) | E (A3) | D (A4) | F (A5) | R (A6) |
|---|---|---|---|---|---|---|---|
| 1 | Windrunner | archer_arrow | archer_spread_shot | archer_locate | archer_fade | archer_scout_bird | archer_holy_arrow |
| 2 | Mirana | archer_arrow | archer_sniper_shot | archer_locate | archer_fade | archer_scout_bird | archer_holy_arrow |
| 3 | Drow Ranger | archer_arrow | **archer_hook** | archer_locate | archer_fade | archer_scout_bird | **archer_grapple_volley** |
| 4 | Clinkz | archer_arrow | archer_explosive_arrow | archer_locate | archer_fade | archer_detonate | archer_holy_arrow |
| 5 | Hoodwink | archer_arrow | archer_spread_shot_volley | archer_locate | archer_fade | archer_scout_bird | archer_holy_arrow |
| 6 | Medusa | archer_arrow | archer_explosive_arrow | archer_locate | archer_fade | archer_detonate | archer_grapple_volley |
| 7 | Sniper | archer_arrow | archer_sniper_shot_deadeye | archer_locate | archer_fade | archer_scout_bird | archer_holy_arrow |

"No gaps" is defined precisely as: **all 42 class×slot cells shown on camera, each with a legible label naming the class, the ability, and its hotkey slot.**

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Watch every class cast every skill, labeled (Priority: P1)

As the reviewer, I open one showcase video and watch each of the 7 classes cast every ability in its bar. For each cast, a large, legible on-screen label tells me the class, the ability name, and its hotkey slot (e.g. "DROW RANGER · Hook (W)"). The camera is framed on the **casting hero** so I can see the ability's animation and its effect on a target that visibly reacts (an enemy yanked toward the caster, set on fire, slowed, etc.). Each cast holds on screen long enough to read the label and see the effect.

**Why this priority**: This is the entire point of the request. Without a labeled, caster-framed showcase there is no watchable proof that each class's skills work — which is exactly what was rejected.

**Independent Test**: Play the showcase video start to finish. Confirm all 42 class×slot cells appear, each with a correct, legible label, camera on the caster, and a visible effect. Deliverable is viable on its own even if User Story 2 is never done.

**Acceptance Scenarios**:

1. **Given** the showcase recording, **When** Drow Ranger's W fires, **Then** the on-screen label reads "DROW RANGER · Hook (W)", the camera is centered on the Drow-Ranger caster (not the victim), and an enemy is visibly pulled toward the caster.
2. **Given** the showcase recording, **When** Drow Ranger's R fires, **Then** the label reads "DROW RANGER · Grapple Volley (R)" and the ult's effect is visible on at least one enemy.
3. **Given** any of the 7 classes, **When** its ability bar is showcased, **Then** all 6 of its slots (Q/W/E/D/F/R) each get their own labeled, caster-framed cast — 42 labeled casts total across the roster.
4. **Given** a passive or non-damaging utility ability (e.g. Locate, Fade, Scout Bird), **When** it is showcased, **Then** the label still names it and the camera shows the caster while its visible sign occurs (stealth shimmer, summoned bird, reveal ring), so no slot is skipped for lacking a damage effect.
5. **Given** the label overlay, **When** read at normal playback on a 1280×720 capture, **Then** the class/ability/slot text is legible without pausing (label persists for the full dwell of each cast).

---

### User Story 2 - Match recording follows the actual fight (Priority: P2)

As the reviewer, I open the FFA match recording and the director camera keeps the live action in frame — it follows the current kill-leader or the nearest active fight — instead of sitting on an idle, uninvolved hero. When I watch, I see kills happen, skills used in real combat, and items bought and procced, all on screen.

**Why this priority**: The match clip is the "real gameplay" companion to the staged showcase. It is secondary because the showcase (US1) is the primary proof of per-class skills; but a match clip that parks on an empty hero actively misleads and was explicitly called out.

**Independent Test**: Play the match recording. Confirm the camera is on an actively-fighting hero (nonzero recent K/D/A activity, or a hero currently casting/being hit) for the large majority of the runtime, and that kills visibly occur on screen.

**Acceptance Scenarios**:

1. **Given** the FFA match recording, **When** any 10-second window is sampled, **Then** the framed hero is one that is fighting, casting, or moving toward combat — not an idle hero standing alone.
2. **Given** a kill occurs during the match, **When** it happens, **Then** the killer or the location of the kill is on screen (the camera does not miss the majority of kills).
3. **Given** the match runs to its kill-limit end, **When** reviewed, **Then** at least one clearly-visible on-screen kill and at least one clearly-visible item purchase/proc are present in the footage.

---

### User Story 3 - Watch every item's effect fire, labeled (Priority: P1)

As the reviewer, I open the showcase recording and — after the 42 skill casts — I see each shop item demonstrated on camera with the same caster-framed camera and on-screen label: above all the three elemental bows firing a burning / frost / lightning arrow at a live target, the three bows fusing into the Elemental Bow, and the active gems, counter items, and ward. I can confirm the elemental bow triggers its elemental arrow by watching, not only by trusting the quality-gate log.

**Why this priority**: This is the explicit follow-up ask ("did you visually validate items or just with logs? I want it visually validated"). The skills were shown on camera (US1); items were only effect-asserted in the quality-gate log (pass=94). A log verdict is the exact tier-of-proof mismatch that got the earlier deliverable rejected, so items need the same watchable treatment.

**Independent Test**: Play the item pass of the showcase video. Confirm each catalog item appears labeled, camera on the carrier; the elemental bows each land their element on a live victim; the three bows fuse into the Elemental Bow; and the active/counter items visibly fire.

**Acceptance Scenarios**:

1. **Given** the item pass, **When** the Phoenix Shortbow / Jötnar's Warbow / Raiju's Longbow steps play, **Then** each fires an arrow that lands a burning / frost / lightning effect on the live victim, on camera, with the item name + effect labeled.
2. **Given** the carrier owns all three component bows, **When** the merge step plays, **Then** the three fuse into the Elemental Bow and a following arrow shows the combined elemental proc.
3. **Given** an item has a visible active/counter effect (Pull/Swap/Burst/Sacrificial/Vision Gem, Dual Arrows, Astral Compass, Ward), **When** its step plays, **Then** the effect fires on camera under its label.
4. **Given** a pure-stat item with no particle (boots, Eagle Eye, Reinforced Bow, Lifesteal Mask, Mana Siphon, Marksman's Luck), **When** its step plays, **Then** it is equipped and labeled honestly (its stat named), with its effect remaining quality-gate-proven — no faked visual.

---

### Edge Cases

- **A class shares an ability with another class** (e.g. Windrunner and several others all have Holy Arrow as R). Each class still gets its own labeled cast of that slot — the showcase is organized by class×slot, not by distinct ability, so shared abilities are shown once per class that carries them.
- **An ability has no live target in range** (utility/self-cast, or the dummy died). The showcase must guarantee a live, in-range target before each cast that needs one (respawn/reposition the dummy), or the cast will visibly do nothing and read as a failure.
- **A probabilistic on-hit effect does not proc on the first cast** during the showcase (e.g. an elemental bow's chance-to-burn). The item pass (US3) force-procs bows under the showcase launch guard so the element lands on the first fired arrow every time — this is a showcase-only override; normal play and the quality gate keep the random roll. (Supersedes the earlier scoping that left item procs to the quality gate only.)
- **Label overlay overlaps the standard game HUD** (ability bar, scoreboard). The label must sit in a clear screen region so it is not obscured by HUD panels at the target capture resolution.
- **The dwell makes the showcase too long.** Total showcase runtime must stay watchable (target trimmed length ~4–5 minutes); dwell per cast is bounded so 42 casts fit.
- **Match has a run where one hero snowballs and others stay idle.** The director must still follow the snowballing (active) hero — idle heroes are correctly *not* followed; "follows the fight" is the goal, not "shows every hero equally."
- **Recording/trim step fails on the VM** (disk, timeout, tunnel drop). The pipeline must leave the raw un-trimmed recording behind so a trim can be retried Mac-side without re-running the match.

## Requirements *(mandatory)*

### Functional Requirements

**Showcase (User Story 1)**

- **FR-001**: The system MUST provide a showcase recording mode, engaged only under the existing tools/validation launch path, that stages each of the 7 classes casting every ability in its bar.
- **FR-002**: For every cast, the system MUST display a persistent on-screen label naming the class, the ability (human-readable name), and its hotkey slot (Q/W/E/D/F/R) for the full duration the cast is held on camera.
- **FR-003**: For every cast, the system MUST frame the camera on the **casting hero** such that the caster and its ability animation are clearly visible (caster not pushed to the screen edge).
- **FR-004**: For every cast that has a target-affecting effect, the system MUST ensure a live enemy target is present and in range so the effect (pull, damage, burn, slow, stun, reveal, summon) is visibly produced on camera.
- **FR-005**: The system MUST cover all 42 class×slot cells of the roster matrix — every slot of every class, including utility/passive-style slots (Locate, Fade, Scout Bird, Detonate) — with no slot skipped.
- **FR-006**: Each cast MUST hold on camera long enough for its label to be read and its effect seen at normal playback (a bounded per-cast dwell).
- **FR-007**: The showcase MUST emit, alongside the recording, a machine-checkable record (log lines and/or chapter markers) enumerating each class×slot cell shown, so completeness can be verified without watching the whole video.
- **FR-008**: The showcase MUST produce a trimmed, watchable video artifact of bounded length delivered to the reviewer's Desktop, plus the raw recording retained for re-trim.

**Match director camera (User Story 2)**

- **FR-009**: The FFA match director camera MUST select, as its follow target, a hero that is currently engaged in combat (recently dealt/took damage, is casting, or is the current kill-leader) rather than an idle hero.
- **FR-010**: The director MUST re-evaluate its follow target on a regular cadence so it moves to where the action is as the fight shifts, and MUST NOT remain locked on a hero that has gone idle while combat continues elsewhere.
- **FR-011**: The director's target-selection logic MUST be expressible as pure, unit-testable decision functions (given hero activity/kill state → chosen follow target), so its behavior is verifiable without running the game.

**Item showcase (User Story 3)**

- **FR-015**: After the 42-cell skill pass, on the SAME recording, the system MUST demonstrate each shop catalog item (plus the fused Elemental Bow) with the same caster-framed camera + on-screen label treatment as the skills.
- **FR-016**: The three elemental bows MUST each fire an arrow that lands their element (burning / frost / lightning) on a live victim on camera; because these are probabilistic on-hit procs, the showcase MUST force the proc (under the showcase launch guard only) so the element lands every time.
- **FR-017**: The system MUST demonstrate the three component bows fusing into the Elemental Bow, followed by an arrow showing the combined elemental proc.
- **FR-018**: Items with a visible active/counter effect (gems, Dual Arrows, Astral Compass, Ward) MUST fire that effect on camera under their label; pure-stat items with no particle MUST be equipped and labeled honestly with no faked visual.
- **FR-019**: The item pass MUST emit a machine-checkable coverage record (item shown + proc-landed log lines) so completeness and proc-landing can be verified without watching, and the force-proc override MUST be inert outside the showcase launch guard so the quality gate's probabilistic proc paths are unchanged.

**Cross-cutting**

- **FR-012**: Neither mode may alter normal gameplay: the showcase mode, the on-screen label overlay, and the director-camera changes MUST be inert in ordinary matches (guarded by the tools/validation launch path or applying only to the spectator/recording camera).
- **FR-013**: The class/ability/slot label text MUST be derived from the authoritative ability-bar definition (the same source that assigns abilities to slots), so a future kit reshuffle cannot silently produce a wrong or stale label.
- **FR-014**: All new decision/label logic MUST have unit tests (the project's existing test harness), and the existing quality-gate and skills-exercise checks MUST continue to pass unchanged.

### Key Entities

- **Class×Slot cell**: one of the 42 (class, hotkey-slot, ability) triples in the roster matrix; the atomic unit the showcase must cover and label.
- **Cast label**: the on-screen caption for a single cast — class display name, ability display name, hotkey slot.
- **Showcase step**: a scheduled single cast — which class, which slot, the target to affect, the camera target (the caster), and the dwell duration.
- **Director follow-target decision**: the chosen hero the match camera should track this evaluation tick, derived from per-hero combat/kill activity.
- **Coverage record**: the enumerated list of class×slot cells actually shown, emitted for completeness verification.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A reviewer watching the showcase video can correctly name the class, ability, and hotkey slot of **100% of the 42 casts** from the on-screen labels alone, without pausing.
- **SC-002**: **All 42 class×slot cells** appear in the showcase, confirmed by the emitted coverage record (0 missing).
- **SC-003**: For every cast that targets an enemy, a visible effect on that enemy occurs on camera in **100%** of casts (no cast where the ability visibly does nothing because no target was present).
- **SC-004**: In the showcase, the casting hero is within the central region of frame (not edge-clipped) for **100%** of casts.
- **SC-005**: The trimmed showcase video is **≤ 6 minutes** long while still showing all 42 labeled casts.
- **SC-006**: In the match recording, sampled at 10-second intervals, the framed hero is actively engaged in combat in **≥ 80%** of samples (baseline before the fix, on the rejected clip, is effectively 0% for the parked-camera window).
- **SC-007**: At least **one on-screen kill** and **one on-screen item purchase/proc** are visible in the match recording.
- **SC-008**: The existing quality gate still reports **pass=94 fail=0** and all unit tests pass after the changes (no gameplay regression).
- **SC-009**: **All 20 items** (19 catalog + fused Elemental Bow) appear labeled on camera in the item pass, confirmed by the emitted item coverage record (0 missing).
- **SC-010**: The three elemental bows each land their element on the live victim on camera, and the fused Elemental Bow lands a combined proc — confirmed by frame review AND the proc-landed log (0 MISSING).
- **SC-011**: The force-proc override is inert outside the showcase launch guard: the quality gate still reports pass=94 fail=0 (SC-008), proving the item pass added no regression to the probabilistic proc paths.

## Assumptions

- The 7-class roster and its per-slot ability assignment are as enumerated from `game/scripts/npc/npc_heroes_custom.txt` above; adding/removing a class or slot later is out of scope for this feature.
- Item proc verification (elemental bows, dual arrows, etc.) remains the **quality gate's** responsibility and is NOT re-shown in the showcase; this feature covers **abilities/skills per class**, not item procs. (The existing item effect proof stands.)
- Recording and trimming run on the existing GCP VM via `scripts/vm.sh`; the interactive cloud login required to reach the VM is performed by the operator (Carlos-only), and the assistant triggers the run once the session is live.
- Target capture resolution is the existing recording resolution (≈1280×720); label sizing/placement is tuned for that.
- The on-screen label is rendered via the existing Panorama HUD layer used by the game (custom overlay), reusing the project's established client-overlay pattern; no new external service.
- "Kill-leader / active fight" for the director is derived from existing in-match hero state (kills, recent damage, casting) already tracked by the match/scoreboard systems; no new persistence.
- The showcase builds on and may refactor the existing `systems/qualityGate/qualityGate.ts` demo/cinematic mode and `systems/skillsExercise.ts`; the match director change is in `systems/matchDirector.ts`.
