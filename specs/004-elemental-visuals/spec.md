# Feature Specification: Persistent Elemental Visual Identity

**Feature Branch**: `004-elemental-visuals`
**Created**: 2026-07-12
**Status**: Draft
**Input**: User description: "Elemental bows and their status effects must be VISIBLY obvious in normal play and in recordings, not just log-proven modifiers. (1) Persistent arrow visual change — once a hero owns an elemental bow, EVERY attack arrow keeps that bow's visual (fire / frost / lightning / fused-distinct); reverts on drop; survives respawn; fused takes precedence. (2) Visible status effects on the victim — burning shows fire on the victim, frost shows the victim visually frozen/iced, lightning shows electric shock. (3) Fused bow procs show the element that procced. (4) Acceptance = frame review per spec 003 workflow; qgate stays 94/0; works in normal play, not showcase-only."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Every arrow carries the bow's element (Priority: P1)

A player buys the Phoenix Shortbow. From that moment, **every** basic-attack
arrow their archer fires looks like a fire arrow — not only on the shots where
the burn procs. Buying Jötnar's Warbow instead makes every arrow a frost
arrow; Raiju's Longbow makes every arrow a lightning arrow. When the three
bows fuse into the Elemental Bow, the arrow changes again to a distinct
combined visual that is recognizably different from all three single-element
arrows. Selling or losing the bow returns the arrow to the archer's normal
look; dying and respawning does NOT lose the bow's arrow visual.

**Why this priority**: This is the reviewer's headline ask — the item must
visibly change the hero, permanently while carried. It is also the strongest
gameplay signal: an opponent can read what bow an enemy carries from the
arrows alone.

**Independent Test**: In any match (no showcase mode), buy one bow, attack a
target, watch the arrow. Drop the bow, attack again, watch it revert. Die and
respawn with the bow, attack again, visual persists.

**Acceptance Scenarios**:

1. **Given** a hero with no elemental bow, **When** they buy the Phoenix Shortbow and attack, **Then** every attack projectile shows a fire visual until the bow leaves their inventory.
2. **Given** a hero carrying Jötnar's Warbow, **When** they attack any target, **Then** the projectile shows a frost visual regardless of whether the frost proc fires on that shot.
3. **Given** a hero carrying Raiju's Longbow, **When** they attack, **Then** the projectile shows a lightning visual.
4. **Given** a hero whose bows fused into the Elemental Bow, **When** they attack, **Then** the projectile shows the fused visual, distinct from all three single-bow visuals.
5. **Given** a hero carrying an elemental bow, **When** the bow is sold, dropped, or removed, **Then** the next attack uses the archer's default projectile.
6. **Given** a hero carrying an elemental bow, **When** they die and respawn, **Then** their attacks still show the bow's projectile visual.
7. **Given** a hero carrying both a single elemental bow and the fused Elemental Bow, **When** they attack, **Then** the fused visual wins.

---

### User Story 2 - Victims visibly burn, freeze, and spark (Priority: P1)

When an elemental proc lands, the victim wears the element for the effect's
duration: a burning victim has visible flames on their body while the burn
damage ticks; a frosted victim looks frozen — an icy tint/overlay plus ice
effect — while the slow lasts; a shocked victim shows electric sparks. All
three read clearly at normal camera distance in a 1600×900 recording — body
effects on the unit, not subtle ground decals.

**Why this priority**: Equal-priority half of the same complaint: the reviewer
frame-checked the current build and the burn/frost/lightning states are nearly
invisible on camera. Status readability is core combat feedback.

**Independent Test**: In any match, get hit by each bow's proc and observe the
victim model: flames while burning, frozen look while slowed, sparks while
shocked — each lasting the effect's full duration.

**Acceptance Scenarios**:

1. **Given** a victim hit by a burning-arrow proc, **When** the burn DoT is active, **Then** visible flames render on the victim's body for the full DoT duration.
2. **Given** a victim hit by a frost-arrow proc, **When** the slow is active, **Then** the victim renders visibly frozen (icy tint/status overlay + ice effect) for the full slow duration.
3. **Given** a victim hit by a lightning-arrow proc, **When** the effect is active, **Then** visible electric sparks/shock effect renders on the victim.
4. **Given** any elemental status active on a victim, **When** viewed at the recording camera distance (1600×900), **Then** the effect is identifiable in a single extracted frame without zooming.

---

### User Story 3 - Fused bow procs show their element (Priority: P2)

The fused Elemental Bow rolls one of fire/frost/lightning per proc. The victim
shows the visual of the element that actually procced — flames when the roll
was fire, frozen when frost, sparks when lightning — so a player can tell what
just hit them.

**Why this priority**: Depends on US2's effects existing; adds per-element
truthfulness for the fused bow.

**Independent Test**: With a fused-bow carrier attacking repeatedly, observe
successive procs showing different element visuals matching the logged element
roll.

**Acceptance Scenarios**:

1. **Given** a fused Elemental Bow proc that rolled fire, **When** it lands, **Then** the victim shows the burning visual (same as US2 fire).
2. **Given** a fused-bow proc that rolled frost, **When** it lands, **Then** the victim shows the frozen visual.
3. **Given** a fused-bow proc that rolled lightning, **When** it lands, **Then** the victim shows the shock visual.

---

### User Story 4 - Frame-verified evidence run (Priority: P2)

The existing automated showcase recording proves the new visuals on camera:
dense frames (15 fps over each bow's proc window, produced automatically by the
pipeline) show (a) a visibly different projectile per bow — fire vs frost vs
lightning vs fused, (b) the victim burning with flames, (c) the victim frozen,
(d) the victim sparking, and (e) the fused projectile distinct from all three
singles. Acceptance is frame review per the spec 003 workflow — log markers
alone never pass the run.

**Why this priority**: The delivery gate. Spec 003 established that visual
claims are only trusted frame-verified; this story extends that harness to the
new visuals, including the dense extraction that spec 003 left as a follow-up.

**Independent Test**: One `vm.sh showcase` invocation produces mp4 + frames +
dense proc-window frames; reviewing the dense frames shows all five items
above.

**Acceptance Scenarios**:

1. **Given** a completed showcase run, **When** dense frames of the four bow steps are compared, **Then** each bow's projectile visual is distinguishable from the others in the frames.
2. **Given** the phoenix proc window's dense frames, **When** reviewed, **Then** the victim visibly burns; likewise frozen for jötnar and sparking for raiju.
3. **Given** the run's log, **When** parsed, **Then** existing machine checks (42/42 skills, 20/20 items, procs landed, FUSED, heartbeats) still pass — the run verdict logic is unchanged or strictly extended.

---

### Edge Cases

- Carrier owns TWO different single bows simultaneously (pre-fuse window): highest-priority element wins deterministically (fused > single; among singles, a fixed documented order) — no flicker between visuals.
- Bow moved to backpack/stash vs active slots: visual follows wherever the effect itself applies today (same slots that grant the proc grant the visual — no divergence).
- Projectile override must not affect ability projectiles (Hook, Holy Arrow, etc.) — only basic-attack arrows.
- Illusions/clones (if any exist in the mode): out of scope; only the real hero's projectile is guaranteed.
- Victim dies mid-effect: particles must not orphan (no effect left floating after death).
- Same victim hit by two different elements at once: both status visuals may coexist; neither may cancel the other's render.
- Showcase inventory-clear between item steps: revert must fire so the next bow's visual is measured from a clean state.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: While a hero carries an elemental bow, ALL of that hero's basic-attack projectiles MUST render that bow's element visual (fire for Phoenix Shortbow, frost for Jötnar's Warbow, lightning for Raiju's Longbow), independent of whether the proc fires.
- **FR-002**: The fused Elemental Bow MUST render a projectile visual distinct from all three single-bow visuals, and MUST take precedence when carried alongside any single bow.
- **FR-003**: The projectile visual MUST revert to the hero's default when no elemental bow remains in inventory (sell/drop/removal), and MUST persist across death/respawn while the bow is carried.
- **FR-004**: A landed burning proc MUST render a visible flame effect on the victim's body for the full DoT duration.
- **FR-005**: A landed frost proc MUST render the victim visibly frozen (status tint/overlay plus ice effect) for the full slow duration.
- **FR-006**: A landed lightning proc MUST render a visible electric shock effect on the victim.
- **FR-007**: Fused-bow procs MUST show the status visual of the element actually rolled for that proc.
- **FR-008**: All victim status visuals MUST be body-level effects readable in a single 1600×900 frame at the standard recording camera distance.
- **FR-009**: Visual changes MUST be purely cosmetic: no change to damage, durations, cooldowns, proc rates, or any quality-gate-verified behavior (gate must stay 94/0 with zero effect-check edits).
- **FR-010**: All visuals MUST be active in normal play (any match) — not gated behind the showcase/tools convar.
- **FR-011**: Victim status particles MUST be cleaned up when the effect ends or the victim dies (no orphaned effects).
- **FR-012**: The automated showcase pipeline MUST additionally produce dense frames (≥10 fps) covering each of the four bow proc windows, automatically, in the same single invocation.
- **FR-013**: The showcase item pass MUST stage each bow so its projectile and its landed status effect are on camera during its dense window (reuse of the existing duel-pad staging).

### Key Entities

- **Element visual set**: per element (fire/frost/lightning/fused) — a projectile visual + a victim status visual + the effect duration it must cover.
- **Bow → element mapping**: Phoenix→fire, Jötnar→frost, Raiju→lightning, Elemental (fused)→all three (per-proc roll), with precedence fused > single.
- **Proc window**: the time span from a bow step's shot to effect end, which the dense extraction must cover on camera.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In dense frames from one showcase run, the four bow projectiles are mutually distinguishable — 4 distinct visuals identified across the four bow windows by frame review.
- **SC-002**: Frame review identifies the victim burning (flames on body) during the phoenix window, frozen during the jötnar window, and sparking during the raiju window — each in at least 2 consecutive dense frames.
- **SC-003**: In normal play (no showcase convar), buying a bow changes the next attack's projectile within one attack; removing it reverts within one attack; respawn keeps it — verified by scripted match + frames or manual play checklist.
- **SC-004**: Quality gate remains 94/0 with zero modifications to effect checks; all existing unit tests pass plus new tests covering the bow→visual mapping and precedence.
- **SC-005**: Existing showcase machine checks (42/42, 20/20, procs, FUSED, heartbeat verdict) still pass on the accepted run.
- **SC-006**: One `vm.sh showcase` invocation yields mp4 + standard frames + dense proc-window frames with no manual post-processing.

## Assumptions

- Only stock Dota 2 particle/status-effect assets are used (no custom-authored particle files); "distinct" means distinct among the chosen stock assets at recording resolution.
- The map's green ambient tint is accepted; asset choices should favor high-contrast effects (saturated orange fire, white-blue frost, bright violet-white lightning).
- The existing proc modifiers keep their gameplay parameters; visuals attach to those modifiers' lifecycle rather than introducing new gameplay state.
- "Every arrow" scope is basic attacks of the carrying hero only; ability projectiles and other units are out of scope.
- The spec 003 evidence workflow (duel pad staging, host-hero carrier, frame-review gate, verdict parser) is the acceptance harness and is reused, not rebuilt.
- Backpack semantics follow whatever the current proc implementation does — the visual and the proc must simply agree.
