# Feature Specification: Playable-Validation Harness (all classes / skills / items proven on video)

**Feature Branch**: `feat/match-recording-video`
**Created**: 2026-07-10
**Status**: Draft
**Input**: User description: "ensure test and ensure all classes / skills / items are working and u record and review it — full plan using specify framework"

## Context

Archer Wars is a Dota 2 custom game (7 playable archer classes, 13 abilities, 19 shop items + 1 fused artifact). Two proof mechanisms exist today and neither, alone, satisfies the owner:

- **Automated quality gate** (`qualityGate/effectChecks.ts` + `itemChecks.ts`): asserts every one of the 13 abilities and 19 items produces a real effect. It has teeth as CODE but is a **staged** sweep (bots teleported to a pedestal, point-blank, one at a time) — the owner rightly says its *video* "validates nothing."
- **Real engine-driven match recording** (`feat/match-recording-video`): bots fight across the map with full kits and a roaming director camera. It PROVES gameplay is authentic. But bots currently buy **zero items** (root cause `botAgent.ts:197` — a bot only commits to the shop when no enemy is visible; in a hot center FFA an enemy is always visible, so it thrashes shop↔engage and never completes a purchase).

The gap: there is no single artifact that is **both authentic (real play, not staged) AND exhaustive (every class/skill/item demonstrably exercised)**, delivered as something a human can watch and trust.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Bots buy and use items in a real match (Priority: P1)

During a normal engine-driven match, bots accumulate gold, travel to a shop, complete purchases, and then actually use what they bought (item actives cast, item procs firing on their arrows) — all while genuinely fighting, not while staged.

**Why this priority**: This is the owner's explicit unmet complaint. Skills already show on video; items do not. Without real item purchase + use, no honest "items work" claim can be made. It is also the hardest blocker (bot-AI/shop-zone behavior), so it gates everything downstream.

**Independent Test**: Run one recorded match; inspect the match's purchase log and the recording. Bots must complete ≥1 purchase each on average and the recording must contain at least one clearly visible item purchase and one item use (active or proc). Verifiable from the match artifacts (purchase-event log) independent of the coverage ledger.

**Acceptance Scenarios**:

1. **Given** an engine-driven match at full difficulty, **When** a bot's gold exceeds an item's cost and it has no immediately-lethal threat, **Then** the bot travels to a shop zone, completes the purchase (gold spent, item added to inventory), and this is recorded as a purchase event.
2. **Given** a bot owns an active item (e.g. ward, swap gem, burst gem), **When** the bot's decision logic calls for it during combat, **Then** the bot casts the item active and its effect is observable.
3. **Given** a bot owns a proc/stat item (e.g. reinforced bow, an elemental bow, dual arrows), **When** the bot lands arrows, **Then** the item's on-hit effect fires and is attributable to that bot.
4. **Given** the same match at the end, **When** the purchase log is tallied, **Then** total bot purchases across the match is greater than zero (target: multiple distinct item ids acquired across the bot population).

---

### User Story 2 - Coverage of every class, skill, and item is observed and reported (Priority: P2)

The match (or a bounded set of matches) exercises the full catalog, and the system emits a machine-generated **coverage ledger** recording which of the 7 classes were played, which of the 13 abilities were cast in real combat, and which of the 19 items (+ the fused artifact) were acquired and used — with any gap explicitly named, not silently omitted.

**Why this priority**: "Ensure ALL classes/skills/items working" requires proof of *completeness*, not a spot check. A single FFA cannot be relied on to randomly surface all 7 classes and all 13 abilities; coverage must be deliberately arranged and then measured. The ledger is what converts "looks like it works" into an auditable claim tied to real play.

**Independent Test**: After the match run, open the coverage ledger. It lists all 7 classes, all 13 abilities, all 19 items with an observed/not-observed status and (for observed) the in-match evidence (which bot, approx. timestamp). Any not-observed entry is listed as a named gap. Ledger is generated from real-match telemetry, not from the staged gate.

**Acceptance Scenarios**:

1. **Given** the bot roster for the recorded run, **When** classes are assigned, **Then** all 7 classes (Assault, Sniper, Shadow, Demolitionist, Ranger, Trapper, Deadeye) are represented across the participating bots, including the 3 tier-locked classes.
2. **Given** the match plays out, **When** the coverage ledger is produced, **Then** each of the 13 abilities has an observed/not-observed status with evidence for observed ones.
3. **Given** the match plays out, **When** the coverage ledger is produced, **Then** each of the 19 shop items (+ fused artifact) has an acquired/used/not-observed status.
4. **Given** any catalog entry was not observed in the recorded run, **When** the ledger is finalized, **Then** that entry is explicitly reported as a gap (no silent truncation) and is either covered by the automated backstop (Story 3) or flagged for follow-up.

---

### User Story 3 - Exhaustive automated backstop stays green (Priority: P2)

The existing automated effect harness — which asserts, for every one of the 13 abilities and every one of the 19 items, that a cast/purchase produces the intended effect — is run and passes, serving as the exhaustive machine guarantee that complements the (necessarily partial) watchable match.

**Why this priority**: The watchable match proves authenticity but cannot economically guarantee 100% of every item's numeric effect on camera. The automated harness already does exhaustive effect-assertion. Keeping it green closes the completeness gap the video cannot, and any coverage gap from Story 2 is acceptable only if the backstop covers it.

**Independent Test**: Run the quality gate; it reports pass/fail per ability and per item and fails if any catalog item lacks a check (`missingCoverage()`). Every ability check and item check passes.

**Acceptance Scenarios**:

1. **Given** the quality gate runs over all 13 abilities, **When** it completes, **Then** every ability's effect assertion passes.
2. **Given** the quality gate runs over all 19 catalog items, **When** it completes, **Then** every item's effect assertion passes and no item is missing a check.
3. **Given** a new class/ability/item is ever added, **When** the gate runs, **Then** a missing check fails the gate (coverage cannot silently regress).

---

### User Story 4 - Deliver a watchable proof video + written review (Priority: P3)

A trimmed, watchable recording plus a short written review are delivered to the owner's Desktop. The review points to concrete timestamps for the key proofs (a class's signature skill in combat, an item purchase, an item in use) and states the coverage result and any gaps plainly.

**Why this priority**: The whole effort exists to give the owner something he can watch and trust in minutes. Without the packaged deliverable + honest review, the internal artifacts don't land.

**Independent Test**: The owner opens the Desktop files and, within a few minutes, can see real combat with skills, at least one item purchase, at least one item use, and read a review that names the coverage numbers and any gaps.

**Acceptance Scenarios**:

1. **Given** a completed recorded run, **When** the deliverable is produced, **Then** a full match video and a short highlight clip exist on the Desktop with descriptive names.
2. **Given** the recording and coverage ledger, **When** the review is written, **Then** it cites timestamps for a skill cast, an item purchase, and an item use, and reports the class/skill/item coverage counts with gaps named.
3. **Given** any gap, **When** the review is written, **Then** the gap is stated honestly (not hidden) with how it is otherwise covered (e.g. automated backstop) or a recommended follow-up.

---

### Edge Cases

- **Bots never reach the shop before dying** — hot-FFA death en route resets progress; behavior must guarantee purchase completion (e.g. protected shop trips, safe respawn-window buying, or shop reachable without crossing the kill zone).
- **`shopZone.isPlayerInside` never trips** — shop-zone geometry vs. bot pathing may prevent the inside-check from firing even when the bot arrives; must be verified, not assumed.
- **A class or ability never surfaces in the FFA** — random assignment leaves a class unplayed; coverage must be arranged deterministically, not left to chance.
- **Camera never frames the moment of proof** — an item purchase or key cast happens off-screen; the director/coverage evidence must still record it (ledger timestamp) even if a given frame missed it.
- **Item effect fires but isn't attributable** — a proc happens but can't be tied to the bot that owns the item; evidence must attribute effect to owner.
- **Tools-host recording artifacts** — desktop-capture leaks (asset browser, idle host HUD) must not be mistaken for gameplay; load phase is trimmed.
- **Automated backstop covers an item the video does not** — acceptable, but the review must say so rather than imply the video proved it.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Bots MUST reliably complete item purchases during a real engine-driven match (gold spent + item added to inventory), not only in the staged gate.
- **FR-002**: The shop-decision behavior MUST resolve the "won't commit to shop while enemies visible" thrash so a bot that should shop actually reaches a shop zone and completes a buy.
- **FR-003**: Bots MUST use acquired items — cast item actives and trigger item procs/stats during combat.
- **FR-004**: The system MUST emit a per-match purchase/usage log capturing each bot purchase (buyer, item id, timestamp) and observable item-use events.
- **FR-005**: The recorded run MUST assign classes such that all 7 classes (including the 3 tier-locked ones) are represented across participating bots.
- **FR-006**: The system MUST produce a coverage ledger listing all 7 classes, all 13 abilities, and all 19 items (+ fused artifact) with an observed status and, for observed entries, in-match evidence (bot + approximate timestamp).
- **FR-007**: The coverage ledger MUST explicitly name any catalog entry not observed in the recorded run (no silent omission).
- **FR-008**: The automated effect harness MUST run over all 13 abilities and all 19 items and pass, and MUST fail if any catalog item lacks a check.
- **FR-009**: The recording MUST capture real combat with skills, at least one item purchase, and at least one item use, framed watchably (director camera reaches the action; load/tool artifacts trimmed).
- **FR-010**: A trimmed full video, a short highlight clip, and a written review MUST be delivered to the owner's Desktop; the review MUST cite timestamps for a skill cast, an item purchase, and an item use, and report coverage counts with gaps named.
- **FR-011**: All existing Mac-runnable gates MUST stay green (Lua transpile, panorama typecheck, unit tests) before any VM recording is triggered.
- **FR-012**: Any coverage gap left unproven on video MUST be either covered by the automated backstop or recorded as an explicit follow-up — never presented as proven.

### Key Entities

- **Class**: A player-selectable archer archetype (7 total: 4 base + 3 tier-locked). Has a signature W skill and an R ultimate; overrides a base hero in place.
- **Ability/Skill**: One of 13 registered ability behaviors mapped to slots Q/W/E/D/F/R across the classes.
- **Item**: One of 19 purchasable shop-catalog rows (+ 1 fused, non-purchasable artifact), organized into shop categories; some active, some proc/stat.
- **Shop zone**: A physical in-arena region where a bot/player must be located to complete a purchase.
- **Purchase event**: A record that a specific bot spent gold and received a specific item at a specific time.
- **Coverage ledger**: A machine-generated manifest mapping every class/ability/item to an observed status + evidence for the recorded run.
- **Deliverable**: The trimmed video + highlight clip + written review handed to the owner.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: In the recorded match, total bot item purchases is greater than zero, with at least 5 distinct item ids acquired across the bot population, and at least one purchase and one item-use event are visible in the recording. (Today: 0.)
- **SC-002**: The coverage ledger reports all 7 classes played, at least 12 of 13 abilities cast in real combat, and at least 12 of 19 items acquired-or-used during the recorded run; every remaining entry is listed as an explicit named gap.
- **SC-003**: The automated effect harness passes for 13 of 13 abilities and 19 of 19 items, with zero missing-coverage failures.
- **SC-004**: The owner can, within 5 minutes of opening the Desktop deliverable, watch real combat showing skills, an item purchase, and an item in use, and read a review that states the coverage counts and names any gaps.
- **SC-005**: Every catalog entry (7 classes / 13 abilities / 19 items) is accounted for as either observed-on-video, passed-by-backstop, or a named follow-up — with no entry unaccounted for.

## Assumptions

- The recording pipeline is the VM path (engine-driven match + roaming director camera + desktop capture) already established on `feat/match-recording-video`; local-Mac runs are limited to transpile/typecheck/unit tests.
- "All classes/skills/items working" is satisfied by the combination of (a) authentic on-video demonstration for a strong majority and (b) the exhaustive automated backstop for the remainder — not by requiring 100% of every numeric effect on camera.
- Bots may be arranged deterministically (class assignment, build orders) for coverage; this is not considered "cheating" so long as the match itself is genuinely played by the bot AI (real movement, targeting, combat, and now real purchasing) — as opposed to teleport-and-stage.
- Seeding items directly into bot inventories is explicitly OUT of scope (rejected as fake proof); items must be earned through real purchases.
- The 3 tier-locked classes can be made bot-selectable for the recorded run without shipping them unlocked to real players.
- One bounded match (~15 min) is the primary vehicle; if a single match cannot surface full coverage, a small deterministic set of runs is acceptable, with the ledger merged across them.
- The `No shop category named 'weapons'/'magics'` console lines are harmless vanilla-UI warnings from the custom `shops.txt` override, not a defect to fix.

## Out of Scope

- Shipping the tier-locked classes as unlocked to real players.
- Reworking the progression/ranking system.
- Fixing the normal-launch loading-screen panorama path (separate parked item).
- Any change to real-player shop economy or balance beyond what bot purchasing requires.
