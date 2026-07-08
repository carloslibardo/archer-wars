# Loading Screen + Autosave Verification Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an animated CSS loading screen that surfaces the local player's cross-match lifetime stats, make those stats land in time, and prove end-to-end that kills persist across matches.

**Architecture:** Three independent slices. (C) A `convex-test` integration test over the real backend `reportMatch`/`getProfiles` functions proves kills accrue across matches. (B) `Progression.fetchProfiles()` fires early (at `CUSTOM_GAME_SETUP`) behind a `fetched` guard so the `archer_wars_progress` net table is populated while the loading UI is visible. (A) A fullscreen animated overlay, added to the existing shared `Hud` CustomUIElement, renders during the loading/setup states and fades the lifetime-stats panel in when the net table lands; it hides itself once gameplay begins.

**Tech Stack:** TypeScript → Lua (TypeScriptToLua) for vscripts; TypeScript → JS (tsc) + hand-authored XML/CSS for Panorama; Convex + Vitest (`convex-test`, `@edge-runtime/vm`) for the backend.

## Global Constraints

- Bun is the package manager/runner. Strict TypeScript. English everywhere.
- Never commit build outputs: `game/scripts/vscripts/**/*.lua` and Panorama JS (`content/panorama/scripts/custom_game/*.js`) are gitignored. Panorama `.xml` and `.css` ARE source and ARE committed. Never edit compiled Lua/JS directly.
- Progression is **fail-open**: absence of backend data must never block or error any UI or gameplay path.
- Archers are base heroes overridden in place; resolve the local player via `Players.GetLocalPlayer()` in Panorama (already the codebase convention).
- Commit messages end with the `Co-Authored-By` trailer used by this repo.

---

### Task 1: Backend end-to-end persistence test (Component C)

Proves the "does it actually save" contract through the real Convex functions (`reportMatch` mutation + `getProfiles` query), which hold the idempotency + DB-accrual logic that the pure `model/stats.test.ts` cannot reach.

**Files:**
- Modify: `backend/package.json` (add dev deps + set up the test env)
- Modify: `backend/vitest.config.ts` (edge-runtime environment for `convex-test`)
- Create: `backend/convex/stats.test.ts` (integration test)

**Interfaces:**
- Consumes: `internal.stats.reportMatch` (args `{ matchId: string; isTestMode: boolean; humanCount: number; players: { steamId: string; name: string; kills: number; won: boolean }[] }`), `internal.stats.getProfiles` (args `{ steamIds: string[] }`, returns `{ profiles: { steamId; name; lifetimeKills; wins; tier; unlockedClasses }[] }`), `schema` from `backend/convex/schema.ts`.
- Produces: nothing consumed downstream (leaf test task).

- [ ] **Step 1: Add the test dependencies**

Run (in `backend/`):
```bash
cd backend && bun add -d convex-test @edge-runtime/vm
```
Expected: `package.json` `devDependencies` now include `convex-test` and `@edge-runtime/vm`.

- [ ] **Step 2: Point vitest at the edge-runtime environment**

`convex-test` runs the Convex function runtime in-memory and requires the `edge-runtime` vitest environment. Edit `backend/vitest.config.ts` to:

```ts
import { defineConfig } from "vitest/config";

// Scope vitest to the backend's own tests; without this, vitest walks up and
// loads the repo-root config (whose deps live in the root node_modules).
export default defineConfig({
    test: {
        include: ["convex/**/*.test.ts"],
        // convex-test executes Convex functions in an in-memory runtime that
        // needs the edge-runtime globals (Request/Response/crypto, etc.).
        environment: "edge-runtime",
        server: { deps: { inline: ["convex-test"] } },
    },
});
```

- [ ] **Step 3: Write the failing integration test**

Create `backend/convex/stats.test.ts`:

```ts
import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";

// convex-test needs a map of the deployment's modules. import.meta.glob is a
// Vite feature available under the edge-runtime vitest environment.
const modules = import.meta.glob("./**/!(*.*.*)*.*s");

const ALICE = "76561198000000001";
const BOB = "76561198000000002";

const report = (matchId: string, aliceKills: number, aliceWon: boolean) => ({
    matchId,
    isTestMode: false,
    humanCount: 2, // >= 2 => ranked-eligible, so kills count
    players: [
        { steamId: ALICE, name: "Alice", kills: aliceKills, won: aliceWon },
        { steamId: BOB, name: "Bob", kills: 1, won: !aliceWon },
    ],
});

const lifetimeKillsOf = async (
    t: ReturnType<typeof convexTest>,
    steamId: string,
): Promise<number> => {
    const { profiles } = await t.query(internal.stats.getProfiles, { steamIds: [steamId] });
    return profiles[0].lifetimeKills;
};

describe("cross-match persistence", () => {
    it("accrues kills across two separate matches", async () => {
        const t = convexTest(schema, modules);

        // Match A: Alice gets 5 kills.
        await t.mutation(internal.stats.reportMatch, report("match-A", 5, true));
        expect(await lifetimeKillsOf(t, ALICE)).toBe(5);

        // Match B (fresh matchId): Alice gets 3 more. Lifetime must accrue.
        await t.mutation(internal.stats.reportMatch, report("match-B", 3, false));
        expect(await lifetimeKillsOf(t, ALICE)).toBe(8);
    });

    it("accrues wins across matches", async () => {
        const t = convexTest(schema, modules);
        await t.mutation(internal.stats.reportMatch, report("w1", 2, true));
        await t.mutation(internal.stats.reportMatch, report("w2", 2, true));
        const { profiles } = await t.query(internal.stats.getProfiles, { steamIds: [ALICE] });
        expect(profiles[0].wins).toBe(2);
    });

    it("is idempotent: replaying a matchId does not double-count", async () => {
        const t = convexTest(schema, modules);
        await t.mutation(internal.stats.reportMatch, report("dup", 5, false));
        await t.mutation(internal.stats.reportMatch, report("dup", 5, false)); // replay
        expect(await lifetimeKillsOf(t, ALICE)).toBe(5); // not 10
    });

    it("returns a zeroed profile for a never-seen player (fail-open)", async () => {
        const t = convexTest(schema, modules);
        const { profiles } = await t.query(internal.stats.getProfiles, {
            steamIds: ["76561198999999999"],
        });
        expect(profiles[0].lifetimeKills).toBe(0);
        expect(profiles[0].wins).toBe(0);
    });
});
```

- [ ] **Step 4: Run the test**

Run (in `backend/`):
```bash
cd backend && bun run test
```
Expected: all four tests **PASS** — this is a characterization test over already-shipped code, so passing proves persistence works. If any FAIL, a real persistence bug exists (stop and switch to superpowers:systematic-debugging before continuing).

- [ ] **Step 5: Commit**

```bash
cd .. && git add backend/package.json backend/bun.lock backend/vitest.config.ts backend/convex/stats.test.ts
git commit -m "test(backend): prove kills persist across matches via convex-test

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 2: Fetch profiles early so the loading UI has data (Component B)

Move the profile fetch to `CUSTOM_GAME_SETUP` (behind a guard) so `archer_wars_progress` is populated while the loading overlay is on screen; keep the existing `GAME_IN_PROGRESS` call as a fallback for when no human was seated yet at setup time.

**Files:**
- Modify: `src/vscripts/systems/progression.ts` (add `fetched` guard to `fetchProfiles`)
- Modify: `src/vscripts/GameMode.ts` (call `fetchProfiles()` inside the existing `CUSTOM_GAME_SETUP` block, ~line 243)

**Interfaces:**
- Consumes: existing `Progression.fetchProfiles(): void`, `GameState.CUSTOM_GAME_SETUP`.
- Produces: `Progression.fetchProfiles()` is now idempotent — safe to call from multiple game states; issues at most one batch of HTTP.

- [ ] **Step 1: Guard `fetchProfiles` against double-firing**

In `src/vscripts/systems/progression.ts`, add a field next to `reported`:

```ts
    private profiles = new Map<PlayerID, Profile>();
    private reported = false;
    private fetched = false;
```

Then change the top of `fetchProfiles()` so it only issues HTTP once, and only after humans are actually seated (so an early call with an empty lobby doesn't "use up" the one fetch):

```ts
    public fetchProfiles(): void {
        if (this.fetched) return;
        const humans = this.seatedHumans();
        if (humans.length === 0) return; // no humans yet — let a later state retry
        this.fetched = true;
        const steamIds = humans.map(h => h.steamId);
        postJson("/profiles", { steamIds }, result => {
```

(The rest of `fetchProfiles` body is unchanged.)

- [ ] **Step 2: Call it early, at custom-game setup**

In `src/vscripts/GameMode.ts`, inside the existing `if (state === GameState.CUSTOM_GAME_SETUP) {` block (~line 243), add the fetch as the first statement so profiles start loading immediately:

```ts
        if (state === GameState.CUSTOM_GAME_SETUP) {
            // Load cross-match profiles early (behind a guard) so the loading
            // overlay can show lifetime stats before gameplay starts. If no
            // human is seated yet, this no-ops and the GAME_IN_PROGRESS call
            // below retries.
            this.progression.fetchProfiles();
            // ... existing seatEarly() + FinishCustomGameSetup timer unchanged
```

The existing `this.progression.fetchProfiles();` at `GAME_IN_PROGRESS` (~line 270) stays as the fallback — now a no-op if the early call already fired.

- [ ] **Step 3: Typecheck + build**

Run (repo root):
```bash
bun run build
```
Expected: build succeeds. The known TSTL truthiness warnings for `scout_bird`/`archer_ward`/`burning_arrow` may appear and are benign; no new errors.

- [ ] **Step 4: Commit**

```bash
git add src/vscripts/systems/progression.ts src/vscripts/GameMode.ts
git commit -m "feat(progression): fetch profiles at setup so loading UI has stats

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

### Task 3: Animated loading overlay with lifetime-stats panel (Component A)

A fullscreen, pure-CSS animated overlay added to the existing shared `Hud` CustomUIElement (the codebase's established "one script + style per panel" pattern). It is visible during loading/setup states and hides once gameplay starts; its stats panel fades in when `archer_wars_progress` lands. No external art — all motion is CSS keyframes.

**Files:**
- Create: `src/panorama/loadingScreen.ts` (→ compiles to `content/panorama/scripts/custom_game/loadingScreen.js`)
- Create: `content/panorama/styles/custom_game/loadingScreen.css` (source, committed)
- Modify: `content/panorama/layout/custom_game/hud.xml` (add script include, style include, and the overlay panel)

**Interfaces:**
- Consumes: `archer_wars_progress` net table (`{ steamId; tier; lifetimeKills; wins; unlocks }`), `Players.GetLocalPlayer()`, `Game.GetState()`, `DOTA_GameState.DOTA_GAMERULES_STATE_PRE_GAME`, `GameEvents.Subscribe("game_rules_state_change", …)`.
- Produces: DOM ids `#LoadingScreen`, `#LoadingStats`, `#LoadingTier`, `#LoadingLifetimeKills`, `#LoadingWins` (referenced by the script and CSS in this same task).

- [ ] **Step 1: Write the overlay script**

Create `src/panorama/loadingScreen.ts`:

```ts
// Fullscreen animated loading overlay (design spec 2026-07-07 §A). Lives inside
// the shared Hud CustomUIElement so it is present during the loading / custom-
// game-setup states, and hides itself once gameplay begins. Reads the local
// player's cross-match profile from `archer_wars_progress` (populated early by
// the CUSTOM_GAME_SETUP fetch) and fades the lifetime-stats panel in when it
// lands. Fail-open: with no profile the stats panel stays in its placeholder.
(function () {
    const root = $("#LoadingScreen");
    if (!root) return;

    const statsPanel = $("#LoadingStats");
    const tierLabel = $("#LoadingTier") as LabelPanel;
    const killsLabel = $("#LoadingLifetimeKills") as LabelPanel;
    const winsLabel = $("#LoadingWins") as LabelPanel;

    function renderStats(): void {
        const entry = CustomNetTables.GetTableValue(
            "archer_wars_progress",
            String(Players.GetLocalPlayer()),
        );
        if (!entry) return; // fail-open: keep the placeholder shimmer
        tierLabel.text = entry.tier;
        killsLabel.text = String(entry.lifetimeKills);
        winsLabel.text = String(entry.wins);
        statsPanel?.SetHasClass("LoadingStats_Ready", true);
    }

    function updateVisibility(): void {
        const started =
            Game.GetState() >= DOTA_GameState.DOTA_GAMERULES_STATE_PRE_GAME;
        root!.SetHasClass("LoadingScreen_Hidden", started);
    }

    renderStats();
    updateVisibility();

    CustomNetTables.SubscribeNetTableListener("archer_wars_progress", () => renderStats());
    GameEvents.Subscribe("game_rules_state_change", () => updateVisibility());
})();
```

- [ ] **Step 2: Write the animated stylesheet**

Create `content/panorama/styles/custom_game/loadingScreen.css`:

```css
/* Loading overlay — all motion is CSS keyframes, no external art
   (design spec 2026-07-07 §A). Class-color accents mirror the four archers. */

.LoadingScreen {
    width: 100%;
    height: 100%;
    background-color: gradient( radial, 50% 40%, 0% 0%, 120% 120%, from( #10131c ), to( #05060a ) );
    opacity: 1;
    transition-property: opacity;
    transition-duration: 0.6s;
    transition-timing-function: ease-in-out;
    flow-children: down;
    horizontal-align: center;
    vertical-align: middle;
}

/* Gameplay started — fade out, then the overlay stops catching layout. */
.LoadingScreen_Hidden {
    opacity: 0;
    visibility: collapse;
}

/* ---- Streaking "arrow" trails across the backdrop ---- */
.LoadingArrows {
    width: 100%;
    height: 100%;
    z-index: 0;
    opacity: 0.55;
}
.LoadingArrow {
    width: 220px;
    height: 3px;
    border-radius: 2px;
    background-color: gradient( linear, 0% 0%, 100% 0%, from( #0000 ), to( #7fd4ff ) );
    x: -240px;
    opacity: 0;
    animation-name: ArrowStreak;
    animation-duration: 2.6s;
    animation-timing-function: ease-in;
    animation-iteration-count: infinite;
}
.LoadingArrow--2 { y: 120px; animation-delay: 0.5s; }
.LoadingArrow--3 { y: 260px; animation-delay: 1.1s; background-color: gradient( linear, 0% 0%, 100% 0%, from( #0000 ), to( #ff9b6b ) ); }
.LoadingArrow--4 { y: 400px; animation-delay: 1.7s; }
.LoadingArrow--5 { y: 540px; animation-delay: 2.2s; background-color: gradient( linear, 0% 0%, 100% 0%, from( #0000 ), to( #b39bff ) ); }

@keyframes ArrowStreak {
    0%   { x: -240px; opacity: 0; }
    15%  { opacity: 0.9; }
    85%  { opacity: 0.9; }
    100% { x: 1920px; opacity: 0; }
}

/* ---- Title ---- */
.LoadingTitle {
    font-size: 68px;
    font-weight: black;
    color: #eaf3ff;
    text-align: center;
    letter-spacing: 6px;
    wash-color: #7fd4ff;
    z-index: 1;
    animation-name: TitlePulse;
    animation-duration: 2.4s;
    animation-timing-function: ease-in-out;
    animation-iteration-count: infinite;
}
@keyframes TitlePulse {
    0%   { wash-color: #3a6a8c; pre-transform-scale2d: 1.0; }
    50%  { wash-color: #9fe1ff; pre-transform-scale2d: 1.03; }
    100% { wash-color: #3a6a8c; pre-transform-scale2d: 1.0; }
}

.LoadingTagline {
    font-size: 22px;
    color: #9fb3c8;
    text-align: center;
    margin-top: 6px;
    letter-spacing: 2px;
    z-index: 1;
}

/* ---- Four class-color accent strip ---- */
.LoadingClassStrip {
    flow-children: right;
    horizontal-align: center;
    margin-top: 18px;
    z-index: 1;
}
.LoadingClassPip {
    width: 54px;
    height: 6px;
    margin: 0px 5px;
    border-radius: 3px;
    animation-name: PipGlow;
    animation-duration: 1.8s;
    animation-iteration-count: infinite;
    animation-timing-function: ease-in-out;
}
.LoadingClassPip--assault { background-color: #7fd4ff; }
.LoadingClassPip--sniper  { background-color: #ffd166; animation-delay: 0.2s; }
.LoadingClassPip--shadow  { background-color: #b39bff; animation-delay: 0.4s; }
.LoadingClassPip--demo    { background-color: #ff9b6b; animation-delay: 0.6s; }
@keyframes PipGlow {
    0%   { opacity: 0.35; }
    50%  { opacity: 1.0; }
    100% { opacity: 0.35; }
}

/* ---- Lifetime-stats panel: hidden shimmer until data lands ---- */
.LoadingStats {
    flow-children: right;
    horizontal-align: center;
    margin-top: 34px;
    opacity: 0.25;
    transition-property: opacity;
    transition-duration: 0.5s;
    z-index: 1;
}
.LoadingStats_Ready { opacity: 1.0; }
.LoadingStat {
    flow-children: down;
    width: 150px;
    horizontal-align: center;
}
.LoadingStatValue {
    font-size: 40px;
    font-weight: bold;
    color: #eaf3ff;
    text-align: center;
}
.LoadingStatCaption {
    font-size: 15px;
    color: #7f93a8;
    text-align: center;
    letter-spacing: 1px;
}

/* ---- Loading pips ---- */
.LoadingPips {
    flow-children: right;
    horizontal-align: center;
    margin-top: 30px;
    z-index: 1;
}
.LoadingPip {
    width: 12px;
    height: 12px;
    border-radius: 6px;
    margin: 0px 6px;
    background-color: #7fd4ff;
    animation-name: PipBounce;
    animation-duration: 1.2s;
    animation-iteration-count: infinite;
    animation-timing-function: ease-in-out;
}
.LoadingPip--2 { animation-delay: 0.15s; }
.LoadingPip--3 { animation-delay: 0.3s; }
@keyframes PipBounce {
    0%   { opacity: 0.3; y: 0px; }
    50%  { opacity: 1.0; y: -8px; }
    100% { opacity: 0.3; y: 0px; }
}
```

- [ ] **Step 3: Wire the overlay into the shared Hud layout**

In `content/panorama/layout/custom_game/hud.xml`:

Add the script include (in `<scripts>`, after the existing `endScreen.js` include):
```xml
        <include src="file://{resources}/scripts/custom_game/loadingScreen.js" />
```

Add the style include (in `<styles>`, after the existing `endScreen.css` include):
```xml
        <include src="file://{resources}/styles/custom_game/loadingScreen.css" />
```

Add the overlay panel as the **last child** of the top-level `<Panel ... class="MainHud">` (last sibling renders on top, so it covers the HUD during loading):
```xml
        <Panel id="LoadingScreen" class="LoadingScreen" hittest="false">
            <Panel class="LoadingArrows" hittest="false">
                <Panel class="LoadingArrow LoadingArrow--1" />
                <Panel class="LoadingArrow LoadingArrow--2" />
                <Panel class="LoadingArrow LoadingArrow--3" />
                <Panel class="LoadingArrow LoadingArrow--4" />
                <Panel class="LoadingArrow LoadingArrow--5" />
            </Panel>
            <Label class="LoadingTitle" text="ARCHER WARS" />
            <Label class="LoadingTagline" text="First to 20 kills wins" />
            <Panel class="LoadingClassStrip" hittest="false">
                <Panel class="LoadingClassPip LoadingClassPip--assault" />
                <Panel class="LoadingClassPip LoadingClassPip--sniper" />
                <Panel class="LoadingClassPip LoadingClassPip--shadow" />
                <Panel class="LoadingClassPip LoadingClassPip--demo" />
            </Panel>
            <Panel id="LoadingStats" class="LoadingStats" hittest="false">
                <Panel class="LoadingStat">
                    <Label id="LoadingTier" class="LoadingStatValue" text="—" />
                    <Label class="LoadingStatCaption" text="TIER" />
                </Panel>
                <Panel class="LoadingStat">
                    <Label id="LoadingLifetimeKills" class="LoadingStatValue" text="—" />
                    <Label class="LoadingStatCaption" text="LIFETIME KILLS" />
                </Panel>
                <Panel class="LoadingStat">
                    <Label id="LoadingWins" class="LoadingStatValue" text="—" />
                    <Label class="LoadingStatCaption" text="WINS" />
                </Panel>
            </Panel>
            <Panel class="LoadingPips" hittest="false">
                <Panel class="LoadingPip LoadingPip--1" />
                <Panel class="LoadingPip LoadingPip--2" />
                <Panel class="LoadingPip LoadingPip--3" />
            </Panel>
        </Panel>
```

- [ ] **Step 4: Build (typecheck + compile Panorama)**

Run (repo root):
```bash
bun run build
```
Expected: build succeeds; `content/panorama/scripts/custom_game/loadingScreen.js` is emitted. No new type errors.

- [ ] **Step 5: Manual playtest**

Run:
```bash
bun run launch
```
Verify:
1. The animated overlay renders (title pulse, arrow streaks, class pips, bouncing loading pips) during loading/setup.
2. The stats panel fades from shimmer to real values (Tier / Lifetime Kills / Wins) once profiles load — for a fresh Steam account this reads `Wood / 0 / 0`, which is correct.
3. The overlay fades out when gameplay begins (state reaches PRE_GAME).
4. With the backend disabled (temporarily set `STATS_BASE_URL = ""` in `src/vscripts/lib/statsConfig.ts`, rebuild), the overlay still animates and the stats panel stays in its muted placeholder — no error, no block. Revert the config change afterward.

- [ ] **Step 6: Commit**

```bash
git add src/panorama/loadingScreen.ts content/panorama/styles/custom_game/loadingScreen.css content/panorama/layout/custom_game/hud.xml
git commit -m "feat(ui): animated loading overlay with lifetime-stats readout

Co-Authored-By: Claude Opus 4.8 (1M context) <noreply@anthropic.com>"
```

---

## Notes on the loading-overlay approach

Dota 2 custom games do not expose a cleanly-replaceable native loading screen; the proven technique (and the one this repo already uses for every other panel) is to render custom UI inside the shared `Hud` CustomUIElement, which is live during the loading/setup states, and gate its visibility on `Game.GetState()`. That is why Component A is a Hud overlay rather than a separate `LoadingScreen` element. Step 5's playtest is where we confirm it actually appears over the loading/setup window on this machine.
