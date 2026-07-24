# Design: Animated loading screen + autosave verification

**Date:** 2026-07-07
**Status:** Approved (brainstorming)

## Problem

Two requests:

1. **Loading screen** — Archer Wars has no custom loading screen. Add an
   animated, on-theme one, using CSS/procedural animation only (no art asset
   pipeline).
2. **Autosave assurance** — cross-match progression (`lifetimeKills`, `wins`,
   `tier`) is already built and wired (`systems/progression.ts` →
   `backend/convex/`), but nothing proves end-to-end that a kill in one match
   persists into the next. Add a real test, and surface lifetime stats to the
   player.

The two compose: the loading screen becomes the surface that shows lifetime
stats, reading the same `archer_wars_progress` net table the killboard already
consumes.

## Current state (verified)

- `ScoreTracker` (`lib/score.ts`) holds in-match kills.
- `Progression` (`systems/progression.ts`):
  - `fetchProfiles()` — POSTs seated-human SteamIDs to `/profiles`, writes each
    result into the `archer_wars_progress` net table. Currently fired at
    `GAME_IN_PROGRESS` (`GameMode.ts:270`).
  - `reportMatch()` — POSTs the match outcome to `/report` at `POST_GAME`
    (`GameMode.ts:275`); backend accrues `lifetimeKills`/`wins` and recomputes
    tier. Idempotent by `matchId`.
  - Fail-open everywhere: no backend ⇒ everyone is a zeroed Wood profile.
- Backend: Convex at `<your-convex-deployment>.convex.site`. `stats.ts` has
  `getProfiles` (internalQuery) + `reportMatch` (internalMutation). Pure logic
  in `model/stats.ts` with unit tests in `model/stats.test.ts`.
- Panorama UI is one shared `Hud` CustomUIElement
  (`custom_ui_manifest.xml`); per-panel TS in `src/panorama/*` compiles to
  `content/panorama/scripts/custom_game/*.js`. `killboard.ts` already reads
  `archer_wars_progress`.
- **Timing constraint:** the loading screen unloads before `GAME_IN_PROGRESS`,
  so with the current fetch point it would have no lifetime data. Design B moves
  the fetch earlier.

## Component A — Animated loading screen

New Dota `LoadingScreen` CustomUIElement. Files:

| File | Role |
|------|------|
| `content/panorama/layout/custom_game/custom_ui_manifest.xml` | Add a `<CustomUIElement type="LoadingScreen" layoutfile=".../loading_screen.xml" />` alongside the existing `Hud`. |
| `content/panorama/layout/custom_game/loading_screen.xml` | New layout: script + style includes, panel tree. |
| `content/panorama/styles/custom_game/loadingScreen.css` | All keyframe animation lives here. |
| `src/panorama/loadingScreen.ts` | Compiles to `loading_screen.js`; wires the stats panel to the net table. |

**Visuals (CSS keyframes, zero external art):**

- Dark arena-gradient backdrop.
- "ARCHER WARS" title with a pulsing glow.
- Arrows streaking/drifting across the screen on a loop (CSS-drawn shapes or
  glyphs, animated with `transform` translate + fade).
- Four class-color accents (the four archer classes) as a small legend strip.
- Tagline: "First to 20 kills wins."
- Animated loading pips / shimmer indicator.

**Stats panel (best-effort, data-dependent):**

- On load, read `archer_wars_progress` for the local player
  (`Players.GetLocalPlayer()` → `Game.GetLocalPlayerID()`), and
  `SubscribeNetTableListener("archer_wars_progress", …)` to update when data
  lands.
- Fields: Tier badge, Lifetime Kills, Wins.
- Until data arrives: a spinner / muted placeholder. When it lands: fade the
  real values in. If it never arrives (backend down / slow): the panel stays in
  its placeholder state — never blocks, never errors. Fail-open, matching the
  rest of progression.

**Minimalism:** keep to the class-color legend strip; no per-class descriptions
or portraits (that is the HUD/class-select's job).

## Component B — Earlier profile fetch

Goal: populate `archer_wars_progress` while the loading screen is still up.

- Add a `private fetched = false` guard to `Progression`; `fetchProfiles()`
  early-returns if already fetched (so calling it from two states is safe and
  fires at most one batch of HTTP).
- Fire `fetchProfiles()` at an earlier game state in `GameMode.ts` — the first
  state where seated humans have valid SteamIDs (`CUSTOM_GAME_SETUP` or hero
  selection). Keep the existing `GAME_IN_PROGRESS` call as a guarded fallback in
  case no human was seated yet at the earlier point.
- No behavior change when the backend is down: `seatedHumans()` +
  `postJson`'s empty-URL / fail-open paths are unchanged.

## Component C — Autosave end-to-end test

New integration test in `backend/` exercising the real Convex functions
(`reportMatch`, `getProfiles`) via the `convex-test` harness — a layer above the
existing pure `model/stats.test.ts`. The idempotency and DB-accrual logic lives
in the Convex function (`stats.ts`), *above* the pure model, so it can only be
proven through the function itself.

**New dev deps required** (not yet in `backend/package.json`): `convex-test` and
`@edge-runtime/vm` (its vitest environment). Add them; if `convex-test` proves
impractical, fall back to a small in-memory `ctx.db` fake driving the same two
functions — but the harness is the preferred path.

Scenarios:

1. **Persists across matches.** Report match A (player X gets K kills, no win) →
   `getProfiles([X])` shows `lifetimeKills == K`, tier recomputed. Report match
   B (player X gets M more) → `getProfiles([X])` shows `lifetimeKills == K + M`.
   This is the literal "does a kill save into the next match" proof.
2. **Win accrual.** A reported win increments `wins`.
3. **Idempotency.** Replaying the same `matchId` returns the cached result and
   does not double-count.
4. **Unknown player.** `getProfiles` for a never-seen SteamID returns a zeroed
   Wood profile (fail-open contract).

Wire into `backend`'s vitest run and CI (`bun run test` path).

## Error handling

- Loading-screen stats panel: never throws; missing/partial net-table data ⇒
  placeholder state. No hard dependency on backend availability.
- Earlier fetch: guarded so double-firing is harmless; fail-open unchanged.
- Test uses `convex-test` in-memory — no network, runs on Mac, deterministic.

## Testing strategy

- **A (loading screen):** manual playtest (`bun run launch`) — verify animation
  renders and stats panel fades in when a profile exists; verify graceful
  placeholder with backend disabled (empty `STATS_BASE_URL`). No unit surface
  for pure-Panorama visuals.
- **B (earlier fetch):** covered indirectly by A's playtest (stats present on
  the loading screen) + existing progression behavior; guard logic is trivial.
- **C:** `convex-test` integration test, automated, in CI.

## Out of scope

- New art assets / image pipeline.
- Per-class descriptions or portraits on the loading screen.
- Any change to the backend schema or scoring math (`model/stats.ts` logic
  unchanged; we only add tests over it and the functions above it).
