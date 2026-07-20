# Shadow-POV Showcase Match Recording — Design

**Date:** 2026-07-14
**Status:** Approved (user picked follow+widen camera and Shadow-strong difficulty mix)

## Goal

Produce a watchable full-match recording on the GPU VM that follows ONE archer —
the Shadow class (Drow) — from its own point of view, through a real 20-kill FFA
against nine bots of **mixed difficulty**, with items/shops surfacing on camera.
The existing `vm-match.ps1` already records a real 20-kill match, but it (a)
roams the camera to the hottest fight and (b) runs all bots at one difficulty.
This spec adds a follow-one-archer camera and per-bot difficulty, then a
recording run that combines them.

## Non-goals

- No change to normal play. Every new knob is a tools-mode convar defaulting off,
  so real matches, the quality gate, and existing `vm-match`/`vm-showcase` runs
  are byte-for-byte unaffected.
- No new art (frost/lightning skin polish and environment art are separate specs).

## Components

### A. Follow-by-hero-name camera — `src/vscripts/systems/matchDirector.ts`

New string convar **`archer_wars_e2e_follow`** (default `""`), registered in
`GameMode.ts`. Empty = today's roaming director. Non-empty = the base unit name
(`GetUnitName()` — the BASE name per the OAA invariant) of the hero to follow;
for Shadow that is `npc_dota_hero_drow_ranger`.

Behavior, evaluated every `RETHINK_INTERVAL_S` (0.75s) inside the existing
`MatchDirector`:

- **Follow target alive** → `focusId = its playerId`. Lock the recording client
  (player 0) camera on it via the existing `SetCameraTarget`, and publish the
  centroid of it + nearby enemies (existing `focusPoint`, `CLUSTER_RADIUS` 1400)
  — this is the "widen to the fight it's in" framing the user chose. Kill-snaps
  are **suppressed** while the target is alive, so the camera stays Shadow-centric
  even when someone else scores.
- **Follow target dead / absent** → fall through to the existing `pickFocus`
  roam (snap to killer, then hottest fight) until it respawns. This is the "brief
  roam to killer when Shadow dead" the user chose.

The follow-vs-roam decision is a pure function `resolveDirectorFocus(followId,
heroes, lastKill, now)` — `followId` already resolved to a playerId (or
undefined when follow is off / the target is dead) by the engine side, which owns
the `GetUnitName()`/`IsAlive()` scan. Pure so vitest covers both branches without
engine globals, mirroring `pickFocus`/`focusPoint`.

If more than one hero shares the follow name (round-robin class wrap can seat two
Drows in a 10-seat table), the lowest playerId wins — deterministic, documented.

### B. Mixed per-bot difficulty — `src/vscripts/bots/difficulty.ts` + `bots/botEngine.ts` + `systems/e2eBots.ts`

New convar **`archer_wars_e2e_diffmix`** (default `0`), tools-mode only. When on,
the Shadow/Drow bot plays `unfair` (active, reaches kills → watchable POV) and
the other bots spread across the four tiers by add-order:
**2 easy · 3 medium · 2 hard · 2 unfair** (`SHOWCASE_FOE_TIERS`).

- Pure `showcaseTierForBot(isShadow, foeIndex): DifficultyParams` in
  `difficulty.ts` — Shadow → `unfair`; otherwise `SHOWCASE_FOE_TIERS[foeIndex %
  len]`. vitest-covered.
- `BotEngine` gains an optional constructor param
  `perBotDifficulty?: ReadonlyMap<PlayerID, DifficultyParams>`; `addBot` uses
  `perBotDifficulty.get(playerId)` ahead of `profileOverride` / the convar.
  Absent → today's behavior exactly.
- `driveWithEngine` builds that map when `diffmix` is on, keyed off each seated
  bot's live `GetUnitName()` (classes are already swapped by the Timer(1)
  `assignClassesForDrive` before Timer(2) `driveWithEngine`). Shadow =
  `ALLOWED_ARCHER_HEROES[2]` (`npc_dota_hero_drow_ranger`).

Difficulty mix composes with validation mode: validation still forces the broad
`shoppingTier`/`locateRule` overrides on top (so items surface), but the per-bot
`aim/dodge/kit/retreat` knobs now vary by tier.

### C. Recording run — `scripts/vm-showcase-match.ps1` + `scripts/vm.sh showmatch`

`vm-showcase-match.ps1` is `vm-match.ps1` plus two launch args
(`+archer_wars_e2e_follow npc_dota_hero_drow_ranger`,
`+archer_wars_e2e_diffmix 1`), `validation=1` (deterministic classes → Drow
guaranteed to exist; gold stipend → shops/items on camera), `director 1`
(follow rides on the director path), `kills 20`, and `LoadSeconds ~1200` (easy
bots slow the match; the run still ends early on the `[E2E] WIN` marker). It
reuses the same `C:\aw-match-result.txt` / `MATCH DONE` sentinel and
kill→timestamp chapter index as `vm-match.ps1`.

`vm.sh showmatch` clones the `match)` case: start VM → sync repo → stage
`vm-showcase-match.ps1` over the `aw_qgate` task → trigger → poll result → pull
`aw-match.mp4` + chapters + result to `artifacts/showmatch/<ts>/`.

## Testing

- **Unit (Mac):** `resolveDirectorFocus` (follow-alive → target; follow-off/dead
  → pickFocus), `showcaseTierForBot` (Shadow → unfair; foe distribution;
  wrap-around), `BotEngine` per-bot difficulty map precedence over convar.
- **VM (Windows GPU):** the `showmatch` run itself — the deliverable video; must
  reach `[E2E] WIN`, no script errors, camera visibly on the Drow archer.

## Risks

- Follow name matching two Drows → lowest playerId (documented, benign).
- Very easy foes could stall the 20-kill finish → bounded `LoadSeconds` cap and
  Shadow-at-unfair keeps kills flowing.
- Director must be enabled for follow to work (follow lives inside MatchDirector)
  — the script sets `director 1`.

## Implementation ledger

**Run 1 (2026-07-14, code complete).** All six code tasks landed on
`004-elemental-visuals`, 394 vitest pass (+7 new), `bun run build` clean (only the
known scout_bird/archer_ward/burning_arrow truthiness warnings):

- A: `resolveDirectorFocus` pure selector + `matchDirector.ts` engine wiring
  (`followName`/`resolveFollowId` scan, kill-snap suppressed while target alive,
  `rethink` follows target). Convar `archer_wars_e2e_follow` registered.
- B: `showcaseTierForBot` + `SHOWCASE_FOE_TIERS` (difficulty.ts), `BotEngine`
  `perBotDifficulty` map (precedence over profile/convar), `buildDiffmixMap` in
  `e2eBots.driveWithEngine`. Convar `archer_wars_e2e_diffmix` registered.
- C: `scripts/vm-showcase-match.ps1` + `scripts/vm.sh showmatch`
  (`MATCH_SCRIPT`/`MATCH_OUTBASE` parameterization of the `match` pipeline).

**PENDING — the recording run itself.** `scripts/vm.sh showmatch` is a ~20-min
billed GPU run on the shared `archer-wars-dev` VM. Gated on: (1) parallel-session
check (`Get-Process dota2` + recent result-file write-times), (2) the VM's
interactive session (the aw_qgate scheduled task, not SSH), (3) user go-ahead.
Verify on the pulled `artifacts/showmatch/<ts>/`: `MATCH RESULT: win=yes`, no
`Script Error`, and the mp4 visibly tracking the Drow archer.

**Run 2–4 (2026-07-14, recording delivered).** VM run of `scripts/vm.sh showmatch`:

- Attempt 1 (`120853Z`): match PASSED — kills=20 win=yes, 0 script errors,
  diffmix confirmed (player 3 = drow = unfair; foes 2 easy/3 med/2 hard/1 unfair),
  director engaged. But the mp4 was **unplayable (no moov atom)**: the win-early-break
  stopped the game while ffmpeg still had ~570s of `-t` left, and `Wait-Process
  90s` wasn't enough for it to finalize. Fixed in `vm-showcase-match.ps1` (commit
  `5eac6b0`): drop the early-break, wait full `LoadSeconds` so ffmpeg's `-t`
  self-finalizes (mirrors vm-match.ps1); `LoadSeconds 900` (win landed at loop
  elapsed 660s in run 1).
- Attempt 2: aborted at the IAP tunnel (VM sshd not ready right after cold boot —
  transient). Attempt 3: triggered the VM task fine, poll process killed
  externally; re-attached with a standalone poll+pull script (VM task runs
  independently of the poll).
- Attempt 3 result (`123626Z`, DELIVERED): **valid mp4, 930s / 155 MB, ffprobe
  clean**; kills=20 win=yes; 0 script errors; diffmix confirmed (player 3 = drow
  = unfair); frames show real FFA gameplay (arena trees/ruins, fights, shop panel,
  "bows fuse into the Elemental Bow" message) ending on the Dire Victory screen.
  Artifact: `artifacts/showmatch/20260714T123626Z/aw-match.mp4` (gitignored, local).
