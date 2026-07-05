# Archer Wars — Progression, Ranking & Tier Classes (Design)

Date: 2026-07-05
Status: approved (Carlos, in-session)
Repo: carloslibardo/archer-wars

## Goal

Cross-match persistence and gamification modeled on the old War3 Archer Wars
progression: every ranked kill and win accrues to a per-player profile keyed
by SteamID; lifetime kills raise the player's tier; tiers unlock new archer
classes (e.g. an extreme-range Sniper-style archer). A player sees their tier,
progress, and locked/unlocked classes in the in-game class-select overlay.

Dota 2 custom games have no built-in cross-match storage, so persistence is an
HTTP backend the game server calls at match start and match end.

## Decisions (locked with Carlos)

1. **Persistence**: HTTP backend, SteamID-keyed. New free **Convex deployment**
   (`archer-wars-stats`), separate from any other product deployment.
2. **Progression model**: lifetime kills → tiers → class unlocks.
3. **New classes**: 3 tier-locked classes recombined from the 11 existing
   abilities (no net-new ability tech in v1).
4. **Ranked gate**: stats record when `isTestMode` (our e2e/tools smoke, so the
   full loop is testable) OR a real Dota lobby with **≥ 2 human players**.
   Solo real games are unranked. Bots never earn stats.
5. **Map**: script-assembled arena now via the "one-time Hammer seed →
   text-DMX transform" pipeline (research-verified); no manual Hammer work
   required from Carlos.

## Architecture

```
Dota game server (vscript)                Convex (archer-wars-stats)
──────────────────────────                ─────────────────────────
systems/progression.ts
  match start ──POST /profiles──────────▶ httpAction getProfiles
    ◀─ per-steamId {lifetimeKills, wins,    reads `players` table
        tier, unlockedClasses}              computes tier + unlocks
  writes `archer_wars_progress` net table
  POST_GAME ──POST /report─────────────▶ httpAction reportMatch
       {matchId, players[], humanCount,     idempotent by matchId
        isTestMode}                         upserts `players`, returns
    ◀─ per-steamId deltas + new tier        new tier/progress deltas
  writes post-game progress net table

Panorama UI
  classSelect: locked cards + unlock requirements from progress net table
  killboard: tier badge per row
  endScreen: "+N kills → X/Y to <next tier>"
```

## Components

### 1. Backend — new Convex project `backend/` in this repo

- **Table `players`**: `steamId` (string, indexed unique), `name`,
  `lifetimeKills`, `wins`, `matches`, `score`, `updatedAt`.
- **Table `matches`**: `matchId` (string, indexed unique) — idempotency ledger;
  a re-reported matchId is a no-op returning the stored result.
- **HTTP actions** (Convex `httpRouter`), auth via `X-AW-Secret` shared-secret
  header checked against `AW_SHARED_SECRET` env var:
  - `POST /profiles` — body `{steamIds: string[]}` → per player
    `{steamId, name, lifetimeKills, wins, tier, unlockedClasses}`.
    Unknown SteamIDs get a zeroed profile (not persisted until first report).
  - `POST /report` — body `{matchId, isTestMode, humanCount, players:
    [{steamId, name, kills, won}]}` → applies the ranked gate, upserts
    players, returns per-player `{killsDelta, lifetimeKills, tier, tierUp}`.
- **Tier thresholds** (single source of truth, exported constant):
  Wood 0 → Bronze 25 → Silver 75 → Gold 200 → Diamond 500 lifetime kills.
- **Score**: `kills + 10 × wins` (stored, reserved for future leaderboard UI).
- Deployed with `bunx convex deploy`; secret set via `bunx convex env set`.

### 2. Game side — `src/vscripts/systems/progression.ts`

- HTTP via `CreateHTTPRequestScriptVM`, JSON bodies, 10 s timeout.
- **Fail-open**: backend unreachable → every player gets the zeroed profile
  (base 4 classes available, nothing recorded, one warning print). The match
  must never block on the backend.
- Match start (heroes seated): collect human SteamIDs
  (`PlayerResource.GetSteamAccountID`, skip fake clients), batch `POST
  /profiles`, write `archer_wars_progress` net table keyed by playerId:
  `{steamId, tier, lifetimeKills, wins, unlockedClasses}`.
- POST_GAME: build report from the existing kill scoreboard + winner, send
  once (guard flag). `isTestMode` = `IsInToolsMode() or e2eEnabled()`.
  `humanCount` = seated non-fake players.
- **Server-side unlock enforcement**: `classSelect.onSelect` rejects picks of
  tier-locked heroes the player has not unlocked (net table consulted
  server-side, so a hand-crafted client event cannot bypass it).

### 3. Tier classes — 3 new locked archers (recombined kits)

| Class | Tier | Kit (existing abilities, retuned KV) |
|---|---|---|
| **Ranger** | Bronze | Spread Shot (wider fan variant) + Scout Bird + Holy Arrow ult |
| **Trapper** | Gold | Explosive Arrow + Detonate + Archer Ward kit + Holy Arrow ult |
| **Deadeye** | Diamond | Sniper Shot (extreme-range variant) + Locate + Fade + Holy Arrow ult |

- New hero entries in `game/scripts/npc/npc_heroes_custom.txt` (windrunner /
  clinkz / mirana bases reused with distinct kits).
- Ability variants are new KV blocks over existing TS ability classes
  (`AbilityValues` retunes — no new Lua/TS ability files unless a variant
  genuinely needs a behavior fork).
- `ALLOWED_ARCHER_HEROES` (heroPick.ts) stays the base-4 list;
  new `TIER_LOCKED_HEROES: Record<heroName, tier>` map added beside it, and
  classSelect validates against `base ∪ unlocked`.

### 4. UI

- **classSelect overlay**: 7 cards. Locked cards dimmed + lock icon +
  "Unlock at <Tier> — <N> lifetime kills" + player's current count. Data from
  `archer_wars_progress` net table. Clicking a locked card does nothing
  (plus a shake/hint style).
- **killboard**: small tier badge per row (color chip per tier).
- **endScreen**: per-local-player progress line
  "+N kills → X/Y to <next tier>" (from post-game net table write).

### 5. Map — scripted arena pipeline

Research verdicts (agent, 2026-07-05): fully-headless-from-scratch is blocked
on the undocumented tile-grid DMX schema; the viable pipeline is
**seed-once → transform-as-text forever**:

1. One-time seed on the VM: minimal arena tile (flat base + 1 plateau +
   1 ramp prefab) authored in Hammer — driven by GUI automation macros on the
   VM (tile editor is deterministic grid-paint), no human required.
2. `Save Copy As Text` → keyvalues2 vmap.
3. `scripts/genmap.py` (Python + Blender Source Tools `datamodel.py`):
   parametrically clone/rotate plateau+ramp prefab instances into a 10-spawn
   radial FFA arena; stamp spawn entities; keep the seed's tile-grid block so
   engine-native high-ground vision/fog works.
4. `dmxconvert` → binary v4 vmap into `content/.../maps/`.
5. `resourcecompiler` → `vmap_c` (already proven CLI on the VM); smoke-test.

v1 scope: pipeline steps 2–5 wired and generating a compilable arena from the
seed; the seed itself may start as the current template map re-saved as text
if GUI-macro seeding drags. R&D follow-up: diff text vmaps before/after known
edits to reverse-engineer the tile schema → zero-GUI terrain generator.

### 6. Testing

- **Backend**: vitest — tier math, idempotent re-report, ranked gate
  (isTestMode / humanCount branches), unknown SteamID zero-profile.
- **Game**: e2e smoke extension — VM smoke points at the dev Convex
  deployment with `isTestMode=true`; console markers assert profile fetch,
  report round-trip, and tier-up printing. Screenshot evidence of locked
  cards rendering.
- **Security**: shared secret required on both endpoints; server-side unlock
  enforcement test (forged client event for a locked hero is rejected).

## Error handling

- Backend down / non-200 / timeout → fail-open (zeroed profiles, no report
  retry storm: one retry then drop with a warning print).
- Duplicate POST_GAME triggers → single-send guard + matchId idempotency.
- Malformed backend response → treated as backend-down.

## Out of scope (v1)

- Web leaderboard site (Convex queries make it cheap later).
- MMR/competitive ladder, seasons, decay.
- Cosmetic unlocks; more than 3 tier classes.
- Sculpted multi-biome terrain beyond the generated radial arena.
