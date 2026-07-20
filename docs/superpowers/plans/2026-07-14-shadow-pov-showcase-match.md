# Shadow-POV Showcase Match — Implementation Plan

> Sub-skill: executing-plans (inline). Spec:
> `docs/superpowers/specs/2026-07-14-shadow-pov-showcase-match-design.md`.

**Goal:** follow-one-archer (Shadow/Drow) camera + mixed per-bot difficulty +
a VM recording run that combines them.

**Global constraints:** every new knob is a tools-mode convar defaulting off;
zero behavior change to normal play, quality gate, or existing VM runs. Pure
logic stays engine-global-free for vitest. English everywhere. Never edit Lua.

---

## Task 1 — `showcaseTierForBot` (pure, difficulty.ts)

- Test `src/vscripts/bots/__tests__/difficulty.test.ts`: Shadow→unfair;
  foeIndex 0,1→easy; 2,3,4→medium; 5,6→hard; 7,8→unfair; wrap (foeIndex 9→easy).
- Add `SHOWCASE_FOE_TIERS` + `showcaseTierForBot(isShadow, foeIndex)` to
  `difficulty.ts`. Run vitest, commit.

## Task 2 — BotEngine per-bot difficulty map

- Test `src/vscripts/bots/__tests__/botEngine.test.ts`: engine built with a
  `perBotDifficulty` map applies the mapped tier (not the convar) for a mapped
  bot; unmapped bot falls back. (Assert via the `[BotEngine] bot added ...
  difficulty <name>` path — expose `driverCount` already exists; add a tiny
  read if needed, else test `showcaseTierForBot` composition at driveWithEngine.)
- Add optional ctor param `perBotDifficulty?: ReadonlyMap<PlayerID,
  DifficultyParams>`; `addBot` prefers `perBotDifficulty.get(playerId)`.
- vitest, commit.

## Task 3 — `resolveDirectorFocus` (pure, matchDirector.ts)

- Test `src/vscripts/systems/__tests__/matchDirector.test.ts`: followId set →
  returns it regardless of clusters; followId undefined → equals `pickFocus`.
- Add `resolveDirectorFocus(followId, heroes, lastKill, now, clusterRadius?)`.
- vitest, commit.

## Task 4 — matchDirector engine wiring (follow convar)

- `followName()` reads `archer_wars_e2e_follow`; `resolveFollowId()` scans fake
  clients for an alive hero whose `GetUnitName()` matches (lowest id wins).
- `rethink()` uses `resolveDirectorFocus(resolveFollowId(), ...)`.
- `onEntityKilled()` skips the snap when `resolveFollowId() !== undefined`.
- Register `archer_wars_e2e_follow` string convar in `GameMode.ts`.
- Build (tstl); commit.

## Task 5 — diffmix wiring (e2eBots.driveWithEngine)

- Register `archer_wars_e2e_diffmix` convar in `GameMode.ts`.
- `diffmixEnabled()` gate; `buildDiffmixMap(roster)` keyed on live `GetUnitName()`
  (Shadow = `ALLOWED_ARCHER_HEROES[2]`), incrementing foeIndex for non-Shadow.
- Pass the map into the `new BotEngine(...)`.
- Build; commit.

## Task 6 — vm-showcase-match.ps1 + vm.sh showmatch

- Clone `vm-match.ps1` → add `+archer_wars_e2e_follow npc_dota_hero_drow_ranger`
  + `+archer_wars_e2e_diffmix 1`; `LoadSeconds 1200`; output notes.
- `vm.sh`: `showmatch)` case cloning `match)`, staging the new script, pulling to
  `artifacts/showmatch/<ts>/`. Update usage line.
- Commit. (No local exec — VM run is user-gated.)

## Task 7 — verify + hand off

- `bun run test` (all green), `bun run build` (clean). Ledger the run in the
  spec. Present the staged `scripts/vm.sh showmatch` command for the user to
  trigger (parallel-session check first).
