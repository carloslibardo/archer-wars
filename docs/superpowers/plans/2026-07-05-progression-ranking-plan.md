# Progression, Ranking & Tier Classes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** SteamID-keyed cross-match progression (lifetime kills → tiers → class unlocks) with a Convex stats backend, ranked-eligibility gating, 3 new tier-locked archer classes, upgraded UI, and a scripted vmap arena pipeline.

**Architecture:** A new standalone Convex project in `backend/` exposes two shared-secret HTTP endpoints (`/profiles`, `/report`). The Dota game server (`src/vscripts/systems/progression.ts`) calls them at match start and POST_GAME via `CreateHTTPRequestScriptVM`, fail-open. Tier math lives once in `src/common/progression.ts`, imported by BOTH the TSTL vscripts and the Convex backend. UI reads two net tables. The map pipeline converts the existing template vmap to text DMX, transforms it in Python, and recompiles.

**Tech Stack:** TypeScript 5.5 (TSTL for vscripts, tsc for Panorama), Convex (backend/), vitest (root, already configured: `bun run test`), Python 3 + Blender Source Tools `datamodel.py` (map pipeline), Windows VM for compile/smoke.

**Spec:** `docs/superpowers/specs/2026-07-05-progression-ranking-design.md`

## Global Constraints

- Bun is the package manager/runner (`bun`, `bunx`). NEVER run builds/tests on Carlos's Mac beyond `bun run test` (pure vitest is allowed locally); Dota compiles and smokes run on the VM.
- Tier thresholds (verbatim, single source of truth in `src/common/progression.ts`): Wood 0, Bronze 25, Silver 75, Gold 200, Diamond 500 lifetime kills.
- Score formula: `kills + 10 × wins`.
- Ranked gate: record iff `isTestMode === true` OR `humanCount >= 2`.
- Fail-open: any backend failure → zeroed profiles, base 4 classes, no crash, one warning `print`.
- All net-table shapes declared in `src/common/netTables.d.ts` AND named in `game/scripts/custom_net_tables.txt`.
- New Panorama panels/overlays keep the existing pattern: IIFE per file, include in `content/panorama/layout/custom_game/hud.xml`.
- Commit style: conventional commits, no GPG (`git commit --no-gpg-sign`).
- Shared-file ownership (avoid parallel conflicts): `GameMode.ts`, `src/common/netTables.d.ts`, `game/scripts/custom_net_tables.txt`, `src/vscripts/systems/classSelect.ts` → Task C3 ONLY. `hud.xml`, `src/panorama/classSelect.ts`, `classSelect.css` → Task D1 ONLY. `src/vscripts/systems/heroPick.ts`, `npc_heroes_custom.txt`, `npc_abilities_custom.txt` → Task C4 ONLY.

---

## Task A1: Shared progression domain (`src/common/progression.ts`)

**Files:**
- Create: `src/common/progression.ts`
- Test: `tests/progression.test.ts`

**Interfaces:**
- Consumes: nothing (pure TS, zero imports — must compile under BOTH tsc and TSTL).
- Produces (everything later tasks import):
  ```typescript
  export type TierName = "Wood" | "Bronze" | "Silver" | "Gold" | "Diamond";
  export interface Tier { name: TierName; minKills: number; }
  export const TIERS: readonly Tier[];
  export const TIER_LOCKED_HEROES: Readonly<Record<string, TierName>>;
  export function tierForKills(lifetimeKills: number): TierName;
  export function unlockedClassesFor(lifetimeKills: number): string[];
  export function nextTierProgress(lifetimeKills: number): { next: TierName; atKills: number } | undefined;
  export function scoreFor(lifetimeKills: number, wins: number): number;
  ```

- [ ] **Step 1: Write the failing test**

```typescript
// tests/progression.test.ts
import { describe, expect, it } from "vitest";
import {
    TIERS,
    TIER_LOCKED_HEROES,
    tierForKills,
    unlockedClassesFor,
    nextTierProgress,
    scoreFor,
} from "../src/common/progression";

describe("tierForKills", () => {
    it("maps thresholds exactly", () => {
        expect(tierForKills(0)).toBe("Wood");
        expect(tierForKills(24)).toBe("Wood");
        expect(tierForKills(25)).toBe("Bronze");
        expect(tierForKills(74)).toBe("Bronze");
        expect(tierForKills(75)).toBe("Silver");
        expect(tierForKills(200)).toBe("Gold");
        expect(tierForKills(499)).toBe("Gold");
        expect(tierForKills(500)).toBe("Diamond");
        expect(tierForKills(9999)).toBe("Diamond");
    });
});

describe("unlockedClassesFor", () => {
    it("Wood unlocks nothing extra", () => {
        expect(unlockedClassesFor(0)).toEqual([]);
    });
    it("Bronze unlocks ranger", () => {
        expect(unlockedClassesFor(25)).toEqual(["npc_dota_hero_ranger_custom"]);
    });
    it("Diamond unlocks all three", () => {
        expect(unlockedClassesFor(500).sort()).toEqual([
            "npc_dota_hero_deadeye_custom",
            "npc_dota_hero_ranger_custom",
            "npc_dota_hero_trapper_custom",
        ]);
    });
});

describe("nextTierProgress", () => {
    it("Wood -> Bronze at 25", () => {
        expect(nextTierProgress(10)).toEqual({ next: "Bronze", atKills: 25 });
    });
    it("Diamond has no next", () => {
        expect(nextTierProgress(500)).toBeUndefined();
    });
});

describe("scoreFor", () => {
    it("kills + 10*wins", () => {
        expect(scoreFor(37, 3)).toBe(67);
    });
});

describe("data integrity", () => {
    it("TIERS ascend strictly", () => {
        for (let i = 1; i < TIERS.length; i++) {
            expect(TIERS[i].minKills).toBeGreaterThan(TIERS[i - 1].minKills);
        }
    });
    it("locked heroes reference real tiers", () => {
        const names = TIERS.map(t => t.name);
        for (const tier of Object.values(TIER_LOCKED_HEROES)) {
            expect(names).toContain(tier);
        }
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `cd ~/carlos/projects/archer-wars && bun run test tests/progression.test.ts`
Expected: FAIL — `Cannot find module '../src/common/progression'`

- [ ] **Step 3: Write the implementation**

```typescript
// src/common/progression.ts
/**
 * Cross-match progression domain — the ONE place tier thresholds, tier-locked
 * heroes, and score math live (design spec 2026-07-05 §"Decisions").
 *
 * Imported by BOTH runtimes:
 *   - Convex backend (`backend/convex/model/stats.ts`) — plain TS
 *   - Dota vscripts via TSTL (`src/vscripts/systems/progression.ts`)
 * so it must stay dependency-free and use no APIs beyond baseline ES.
 */
export type TierName = "Wood" | "Bronze" | "Silver" | "Gold" | "Diamond";

export interface Tier {
    name: TierName;
    minKills: number;
}

/** Ascending by minKills — tierForKills depends on this ordering. */
export const TIERS: readonly Tier[] = [
    { name: "Wood", minKills: 0 },
    { name: "Bronze", minKills: 25 },
    { name: "Silver", minKills: 75 },
    { name: "Gold", minKills: 200 },
    { name: "Diamond", minKills: 500 },
];

/**
 * Tier-locked archer classes (design spec §3). The base 4 archers in
 * `systems/heroPick.ts#ALLOWED_ARCHER_HEROES` are always available and are
 * intentionally NOT listed here.
 */
export const TIER_LOCKED_HEROES: Readonly<Record<string, TierName>> = {
    npc_dota_hero_ranger_custom: "Bronze",
    npc_dota_hero_trapper_custom: "Gold",
    npc_dota_hero_deadeye_custom: "Diamond",
};

export function tierForKills(lifetimeKills: number): TierName {
    let current: TierName = TIERS[0].name;
    for (const tier of TIERS) {
        if (lifetimeKills >= tier.minKills) current = tier.name;
    }
    return current;
}

function tierRank(name: TierName): number {
    for (let i = 0; i < TIERS.length; i++) {
        if (TIERS[i].name === name) return i;
    }
    return 0;
}

export function unlockedClassesFor(lifetimeKills: number): string[] {
    const rank = tierRank(tierForKills(lifetimeKills));
    const unlocked: string[] = [];
    for (const heroName in TIER_LOCKED_HEROES) {
        if (tierRank(TIER_LOCKED_HEROES[heroName]) <= rank) unlocked.push(heroName);
    }
    return unlocked;
}

export function nextTierProgress(
    lifetimeKills: number,
): { next: TierName; atKills: number } | undefined {
    for (const tier of TIERS) {
        if (tier.minKills > lifetimeKills) return { next: tier.name, atKills: tier.minKills };
    }
    return undefined;
}

export function scoreFor(lifetimeKills: number, wins: number): number {
    return lifetimeKills + 10 * wins;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test tests/progression.test.ts`
Expected: PASS (all suites)

- [ ] **Step 5: Commit**

```bash
git add src/common/progression.ts tests/progression.test.ts
git commit --no-gpg-sign -m "feat(progression): shared tier/unlock/score domain module"
```

---

## Task B1: Convex backend scaffold + pure stats model

**Files:**
- Create: `backend/package.json`, `backend/tsconfig.json`, `backend/convex/schema.ts`, `backend/convex/model/stats.ts`
- Test: `backend/convex/model/stats.test.ts`

**Interfaces:**
- Consumes: `src/common/progression.ts` (Task A1) via relative import `../../../src/common/progression`.
- Produces (used by Task B2's HTTP actions):
  ```typescript
  export interface ReportedPlayer { steamId: string; name: string; kills: number; won: boolean; }
  export interface MatchReport { matchId: string; isTestMode: boolean; humanCount: number; players: ReportedPlayer[]; }
  export interface StoredPlayer { steamId: string; name: string; lifetimeKills: number; wins: number; matches: number; score: number; }
  export interface PlayerResult { steamId: string; killsDelta: number; lifetimeKills: number; wins: number; tier: TierName; tierUp: boolean; }
  export function isRankedEligible(report: Pick<MatchReport, "isTestMode" | "humanCount">): boolean;
  export function applyReport(report: MatchReport, existing: Map<string, StoredPlayer>): { upserts: StoredPlayer[]; results: PlayerResult[] };
  export function profileFor(steamId: string, stored: StoredPlayer | undefined): { steamId: string; name: string; lifetimeKills: number; wins: number; tier: TierName; unlockedClasses: string[] };
  ```

- [ ] **Step 1: Scaffold the backend project**

```jsonc
// backend/package.json
{
    "name": "archer-wars-stats",
    "private": true,
    "scripts": {
        "dev": "convex dev",
        "deploy": "convex deploy",
        "test": "vitest run"
    },
    "dependencies": {
        "convex": "^1.17.0"
    },
    "devDependencies": {
        "typescript": "5.5.2",
        "vitest": "^2.0.0"
    }
}
```

```jsonc
// backend/tsconfig.json
{
    "compilerOptions": {
        "target": "ES2021",
        "module": "ESNext",
        "moduleResolution": "Bundler",
        "strict": true,
        "skipLibCheck": true,
        "noEmit": true
    },
    "include": ["convex/**/*.ts", "../src/common/progression.ts"]
}
```

```typescript
// backend/convex/schema.ts
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
    players: defineTable({
        steamId: v.string(),
        name: v.string(),
        lifetimeKills: v.number(),
        wins: v.number(),
        matches: v.number(),
        score: v.number(),
        updatedAt: v.number(),
    }).index("by_steamId", ["steamId"]),

    // Idempotency ledger: one row per reported matchId, storing the results
    // payload so a duplicate report returns the original outcome verbatim.
    matches: defineTable({
        matchId: v.string(),
        resultsJson: v.string(),
    }).index("by_matchId", ["matchId"]),
});
```

Run: `cd backend && bun install`
Expected: lockfile created, convex + vitest installed.

- [ ] **Step 2: Write the failing model test**

```typescript
// backend/convex/model/stats.test.ts
import { describe, expect, it } from "vitest";
import { applyReport, isRankedEligible, profileFor, type MatchReport, type StoredPlayer } from "./stats";

const player = (steamId: string, kills: number, won = false) => ({
    steamId,
    name: `p-${steamId}`,
    kills,
    won,
});

const baseReport = (over: Partial<MatchReport> = {}): MatchReport => ({
    matchId: "m1",
    isTestMode: false,
    humanCount: 2,
    players: [player("76561198000000001", 7, true), player("76561198000000002", 3)],
    ...over,
});

describe("isRankedEligible", () => {
    it("test mode always ranked", () => {
        expect(isRankedEligible({ isTestMode: true, humanCount: 0 })).toBe(true);
    });
    it("real match needs >=2 humans", () => {
        expect(isRankedEligible({ isTestMode: false, humanCount: 1 })).toBe(false);
        expect(isRankedEligible({ isTestMode: false, humanCount: 2 })).toBe(true);
    });
});

describe("applyReport", () => {
    it("creates new players with correct math", () => {
        const { upserts, results } = applyReport(baseReport(), new Map());
        const winner = upserts.find(u => u.steamId === "76561198000000001")!;
        expect(winner).toMatchObject({ lifetimeKills: 7, wins: 1, matches: 1, score: 17 });
        const winnerResult = results.find(r => r.steamId === "76561198000000001")!;
        expect(winnerResult).toMatchObject({ killsDelta: 7, tier: "Wood", tierUp: false });
    });

    it("accumulates onto existing players and detects tierUp", () => {
        const existing = new Map<string, StoredPlayer>([
            ["76561198000000001", { steamId: "76561198000000001", name: "old", lifetimeKills: 20, wins: 0, matches: 3, score: 20 }],
        ]);
        const { upserts, results } = applyReport(baseReport(), existing);
        const p = upserts.find(u => u.steamId === "76561198000000001")!;
        expect(p.lifetimeKills).toBe(27); // 20 + 7 => crosses Bronze at 25
        const r = results.find(x => x.steamId === "76561198000000001")!;
        expect(r.tier).toBe("Bronze");
        expect(r.tierUp).toBe(true);
    });

    it("unranked report produces zero upserts but still returns results", () => {
        const { upserts, results } = applyReport(baseReport({ humanCount: 1 }), new Map());
        expect(upserts).toEqual([]);
        expect(results).toHaveLength(2);
        expect(results[0].killsDelta).toBe(0);
    });
});

describe("profileFor", () => {
    it("unknown steamId gets a zeroed profile", () => {
        expect(profileFor("765611980000000099", undefined)).toEqual({
            steamId: "765611980000000099",
            name: "",
            lifetimeKills: 0,
            wins: 0,
            tier: "Wood",
            unlockedClasses: [],
        });
    });
    it("known player derives tier + unlocks", () => {
        const stored: StoredPlayer = { steamId: "s", name: "n", lifetimeKills: 210, wins: 4, matches: 9, score: 250 };
        const p = profileFor("s", stored);
        expect(p.tier).toBe("Gold");
        expect(p.unlockedClasses.sort()).toEqual(["npc_dota_hero_ranger_custom", "npc_dota_hero_trapper_custom"]);
    });
});
```

Run: `cd backend && bun run test`
Expected: FAIL — `Cannot find module './stats'`

- [ ] **Step 3: Write the pure model**

```typescript
// backend/convex/model/stats.ts
/**
 * Pure stats math — no Convex context, fully unit-testable. HTTP actions
 * (`../http.ts`) do IO (read existing rows, write upserts) around these.
 */
import {
    scoreFor,
    tierForKills,
    unlockedClassesFor,
    type TierName,
} from "../../../src/common/progression";

export interface ReportedPlayer {
    steamId: string;
    name: string;
    kills: number;
    won: boolean;
}

export interface MatchReport {
    matchId: string;
    isTestMode: boolean;
    humanCount: number;
    players: ReportedPlayer[];
}

export interface StoredPlayer {
    steamId: string;
    name: string;
    lifetimeKills: number;
    wins: number;
    matches: number;
    score: number;
}

export interface PlayerResult {
    steamId: string;
    killsDelta: number;
    lifetimeKills: number;
    wins: number;
    tier: TierName;
    tierUp: boolean;
}

/** Ranked gate (design spec §"Decisions" #4). */
export function isRankedEligible(report: Pick<MatchReport, "isTestMode" | "humanCount">): boolean {
    return report.isTestMode || report.humanCount >= 2;
}

export function applyReport(
    report: MatchReport,
    existing: Map<string, StoredPlayer>,
): { upserts: StoredPlayer[]; results: PlayerResult[] } {
    const ranked = isRankedEligible(report);
    const upserts: StoredPlayer[] = [];
    const results: PlayerResult[] = [];

    for (const p of report.players) {
        const prev = existing.get(p.steamId);
        const prevKills = prev?.lifetimeKills ?? 0;
        const killsDelta = ranked ? p.kills : 0;
        const winsDelta = ranked && p.won ? 1 : 0;
        const lifetimeKills = prevKills + killsDelta;
        const wins = (prev?.wins ?? 0) + winsDelta;

        if (ranked) {
            upserts.push({
                steamId: p.steamId,
                name: p.name || prev?.name || "",
                lifetimeKills,
                wins,
                matches: (prev?.matches ?? 0) + 1,
                score: scoreFor(lifetimeKills, wins),
            });
        }

        results.push({
            steamId: p.steamId,
            killsDelta,
            lifetimeKills,
            wins,
            tier: tierForKills(lifetimeKills),
            tierUp: tierForKills(prevKills) !== tierForKills(lifetimeKills),
        });
    }

    return { upserts, results };
}

export function profileFor(
    steamId: string,
    stored: StoredPlayer | undefined,
): {
    steamId: string;
    name: string;
    lifetimeKills: number;
    wins: number;
    tier: TierName;
    unlockedClasses: string[];
} {
    const lifetimeKills = stored?.lifetimeKills ?? 0;
    return {
        steamId,
        name: stored?.name ?? "",
        lifetimeKills,
        wins: stored?.wins ?? 0,
        tier: tierForKills(lifetimeKills),
        unlockedClasses: unlockedClassesFor(lifetimeKills),
    };
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `cd backend && bun run test`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add backend/
git commit --no-gpg-sign -m "feat(backend): convex scaffold + pure stats model with ranked gate"
```

---

## Task B2: HTTP endpoints (`/profiles`, `/report`) with shared-secret auth

**Files:**
- Create: `backend/convex/http.ts`, `backend/convex/stats.ts` (queries/mutations the actions call)
- Test: extend `backend/convex/model/stats.test.ts` is NOT needed; endpoint auth logic gets its own pure helper test in `backend/convex/model/auth.test.ts`
- Create: `backend/convex/model/auth.ts`

**Interfaces:**
- Consumes: Task B1's model exports; Convex `httpRouter`/`httpAction`.
- Produces (the wire contract Task C2's vscript client depends on — copy exactly):
  - `POST /profiles` body `{"steamIds": ["..."]}` → `200` `{"profiles": [{steamId, name, lifetimeKills, wins, tier, unlockedClasses}]}`
  - `POST /report` body `{"matchId": "...", "isTestMode": bool, "humanCount": n, "players": [{steamId, name, kills, won}]}` → `200` `{"results": [{steamId, killsDelta, lifetimeKills, wins, tier, tierUp}]}`
  - Both require header `X-AW-Secret: <AW_SHARED_SECRET env>`; wrong/missing → `401`.
  - Duplicate `matchId` → `200` with the ORIGINAL stored results (idempotent).

- [ ] **Step 1: Write failing auth-helper test**

```typescript
// backend/convex/model/auth.test.ts
import { describe, expect, it } from "vitest";
import { isAuthorized } from "./auth";

describe("isAuthorized", () => {
    it("accepts matching secret", () => {
        expect(isAuthorized("s3cret", "s3cret")).toBe(true);
    });
    it("rejects mismatch, empty, and unset", () => {
        expect(isAuthorized("nope", "s3cret")).toBe(false);
        expect(isAuthorized(null, "s3cret")).toBe(false);
        expect(isAuthorized("s3cret", undefined)).toBe(false); // env unset => closed
        expect(isAuthorized("", "")).toBe(false);
    });
});
```

Run: `cd backend && bun run test`
Expected: FAIL — `Cannot find module './auth'`

- [ ] **Step 2: Implement auth helper**

```typescript
// backend/convex/model/auth.ts
/** Fail-closed shared-secret check: env unset or empty means NOTHING passes. */
export function isAuthorized(provided: string | null, expected: string | undefined): boolean {
    return !!expected && expected.length > 0 && provided === expected;
}
```

Run: `cd backend && bun run test` → PASS.

- [ ] **Step 3: Implement Convex functions + HTTP router**

```typescript
// backend/convex/stats.ts
import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { applyReport, profileFor, type MatchReport, type StoredPlayer } from "./model/stats";

const reportedPlayer = v.object({
    steamId: v.string(),
    name: v.string(),
    kills: v.number(),
    won: v.boolean(),
});

export const getProfiles = internalQuery({
    args: { steamIds: v.array(v.string()) },
    handler: async (ctx, { steamIds }) => {
        const profiles = [];
        for (const steamId of steamIds) {
            const row = await ctx.db
                .query("players")
                .withIndex("by_steamId", q => q.eq("steamId", steamId))
                .unique();
            profiles.push(profileFor(steamId, row ?? undefined));
        }
        return { profiles };
    },
});

export const reportMatch = internalMutation({
    args: {
        matchId: v.string(),
        isTestMode: v.boolean(),
        humanCount: v.number(),
        players: v.array(reportedPlayer),
    },
    handler: async (ctx, report) => {
        // Idempotency: a matchId we've seen returns its stored results verbatim.
        const seen = await ctx.db
            .query("matches")
            .withIndex("by_matchId", q => q.eq("matchId", report.matchId))
            .unique();
        if (seen) return JSON.parse(seen.resultsJson);

        const existing = new Map<string, StoredPlayer>();
        for (const p of report.players) {
            const row = await ctx.db
                .query("players")
                .withIndex("by_steamId", q => q.eq("steamId", p.steamId))
                .unique();
            if (row) {
                existing.set(p.steamId, {
                    steamId: row.steamId,
                    name: row.name,
                    lifetimeKills: row.lifetimeKills,
                    wins: row.wins,
                    matches: row.matches,
                    score: row.score,
                });
            }
        }

        const { upserts, results } = applyReport(report as MatchReport, existing);

        for (const up of upserts) {
            const row = await ctx.db
                .query("players")
                .withIndex("by_steamId", q => q.eq("steamId", up.steamId))
                .unique();
            if (row) await ctx.db.patch(row._id, { ...up, updatedAt: Date.now() });
            else await ctx.db.insert("players", { ...up, updatedAt: Date.now() });
        }

        const response = { results };
        await ctx.db.insert("matches", { matchId: report.matchId, resultsJson: JSON.stringify(response) });
        return response;
    },
});
```

```typescript
// backend/convex/http.ts
import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { isAuthorized } from "./model/auth";

const http = httpRouter();

function unauthorized(): Response {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
}

function ok(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
    });
}

http.route({
    path: "/profiles",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
        if (!isAuthorized(request.headers.get("X-AW-Secret"), process.env.AW_SHARED_SECRET)) {
            return unauthorized();
        }
        const body = await request.json();
        if (!Array.isArray(body?.steamIds)) {
            return new Response(JSON.stringify({ error: "steamIds required" }), { status: 400 });
        }
        const result = await ctx.runQuery(internal.stats.getProfiles, { steamIds: body.steamIds });
        return ok(result);
    }),
});

http.route({
    path: "/report",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
        if (!isAuthorized(request.headers.get("X-AW-Secret"), process.env.AW_SHARED_SECRET)) {
            return unauthorized();
        }
        const body = await request.json();
        if (typeof body?.matchId !== "string" || !Array.isArray(body?.players)) {
            return new Response(JSON.stringify({ error: "matchId and players required" }), { status: 400 });
        }
        const result = await ctx.runMutation(internal.stats.reportMatch, {
            matchId: body.matchId,
            isTestMode: !!body.isTestMode,
            humanCount: Number(body.humanCount ?? 0),
            players: body.players.map((p: any) => ({
                steamId: String(p.steamId),
                name: String(p.name ?? ""),
                kills: Number(p.kills ?? 0),
                won: !!p.won,
            })),
        });
        return ok(result);
    }),
});

export default http;
```

- [ ] **Step 4: Typecheck + tests**

Run: `cd backend && bunx tsc -p tsconfig.json && bun run test`
Expected: tsc clean (note: `_generated` won't exist until `convex dev` runs once — if tsc fails ONLY on `_generated` imports, that's acceptable at this stage; the deploy task validates them).

- [ ] **Step 5: Commit**

```bash
git add backend/convex/
git commit --no-gpg-sign -m "feat(backend): /profiles and /report HTTP endpoints with shared-secret auth + matchId idempotency"
```

---

## Task B3 (OPERATOR — primary session, not a subagent): create Convex deployment + secret

- [ ] `cd backend && bunx convex dev --once` (interactive project create → team default, project `archer-wars-stats`) — generates `_generated/`, `.env.local` with dev URL.
- [ ] `bunx convex env set AW_SHARED_SECRET <generated 32-hex>` (generate: `openssl rand -hex 16`).
- [ ] Verify: `curl -s -X POST <deployment-http-url>/profiles -H 'X-AW-Secret: <secret>' -H 'Content-Type: application/json' -d '{"steamIds":["1"]}'` → `{"profiles":[{"steamId":"1",...,"tier":"Wood"}]}`; without header → 401.
- [ ] Record the HTTP-actions URL (`https://<slug>.convex.site`) for Task C1's config.
- [ ] Commit any `_generated` artifacts per Convex defaults (`.gitignore` respected).

---

## Task C1: vscript HTTP client + stats config

**Files:**
- Create: `src/vscripts/lib/statsConfig.ts`, `src/vscripts/lib/httpJson.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (Task C2 imports):
  ```typescript
  // statsConfig.ts
  export const STATS_BASE_URL: string; // "" disables progression entirely
  export const STATS_SHARED_SECRET: string;
  // httpJson.ts
  export function postJson(path: string, body: unknown, onDone: (result: unknown | undefined) => void): void;
  ```

- [ ] **Step 1: statsConfig**

```typescript
// src/vscripts/lib/statsConfig.ts
/**
 * Stats backend wiring. SHIPPED INSIDE THE ADDON — Valve hosts custom-game
 * servers, so there is no server-side env to read; the secret here only
 * deters drive-by spam, it is not a trust boundary (the backend's ranked
 * gate + idempotency are). Dev deployment by default; swap both values in
 * the ship commit when a prod deployment exists.
 *
 * Empty STATS_BASE_URL disables all progression HTTP (fail-open to base game).
 */
export const STATS_BASE_URL = "<convex .site URL from Task B3>";
export const STATS_SHARED_SECRET = "<AW_SHARED_SECRET from Task B3>";
```

(Executor: take both real values from Task B3's output — they are recorded in the task journal/PR description. If B3 has not run yet, leave `""` placeholders and note it in the commit body; Task F1 fills them.)

- [ ] **Step 2: httpJson wrapper**

```typescript
// src/vscripts/lib/httpJson.ts
import { STATS_BASE_URL, STATS_SHARED_SECRET } from "./statsConfig";

/**
 * Fire a JSON POST to the stats backend. Fail-open by contract (design spec
 * §"Error handling"): every failure path calls onDone(undefined) exactly
 * once — timeout, non-200, empty body, JSON parse error, or no URL
 * configured. One retry on failure, then give up with a warning print.
 */
export function postJson(
    path: string,
    body: unknown,
    onDone: (result: unknown | undefined) => void,
): void {
    if (STATS_BASE_URL === "") {
        onDone(undefined);
        return;
    }
    send(path, json.encode(body), 1, onDone);
}

function send(
    path: string,
    payload: string,
    attemptsLeft: number,
    onDone: (result: unknown | undefined) => void,
): void {
    const request = CreateHTTPRequestScriptVM("POST", STATS_BASE_URL + path);
    request.SetHTTPRequestHeaderValue("Content-Type", "application/json");
    request.SetHTTPRequestHeaderValue("X-AW-Secret", STATS_SHARED_SECRET);
    request.SetHTTPRequestRawPostBody("application/json", payload);
    request.SetHTTPRequestNetworkActivityTimeout(10);
    request.Send(response => {
        if (response.StatusCode === 200 && response.Body !== undefined && response.Body !== "") {
            const [ok, parsed] = pcall(() => json.decode(response.Body));
            if (ok) {
                onDone(parsed);
                return;
            }
        }
        if (attemptsLeft > 0) {
            send(path, payload, attemptsLeft - 1, onDone);
            return;
        }
        print(`[Progression] WARN backend ${path} failed (status ${response.StatusCode}) — fail-open`);
        onDone(undefined);
    });
}
```

NOTE for executor: TSTL environment — `json.encode`/`json.decode` come from Valve's Lua `json` global (available in Dota vscripts as `json.encode`/`json.decode` via the `dota-lua-types` declarations; if the declaration name differs, check `node_modules/@moddota/dota-lua-types` for `json` or `JSON` and adjust — the smoke run in Task F1 is the ground truth). `pcall` is declared by TSTL's lua types.

- [ ] **Step 3: Typecheck**

Run: `bunx tstl --project src/vscripts/tsconfig.json --noEmit 2>&1 | tail -5` (or full build if --noEmit unsupported: `bun run build:vscripts`)
Expected: no NEW errors from these two files.

- [ ] **Step 4: Commit**

```bash
git add src/vscripts/lib/statsConfig.ts src/vscripts/lib/httpJson.ts
git commit --no-gpg-sign -m "feat(progression): stats backend config + fail-open JSON HTTP client"
```

---

## Task C2: `systems/progression.ts` — profile fetch, match report, unlock checks

**Files:**
- Create: `src/vscripts/systems/progression.ts`

**Interfaces:**
- Consumes: A1 (`tierForKills`, `unlockedClassesFor`, `nextTierProgress`, `TIER_LOCKED_HEROES`), C1 (`postJson`), existing `ScoreTracker` (`getKills`, `winner`), `e2eEnabled` from `./e2eBots`.
- Produces (Task C3 wires into GameMode + ClassSelect):
  ```typescript
  export class Progression {
      constructor(score: ScoreTracker);
      public fetchProfiles(): void;              // call once when match goes live
      public reportMatch(): void;                // call once at POST_GAME (internally guarded)
      public isUnlockedFor(playerId: PlayerID, heroName: string): boolean;
  }
  ```
- Net tables written (declared by Task C3):
  - `archer_wars_progress` key=playerId: `{ steamId: string; tier: string; lifetimeKills: number; wins: number; unlocks: Record<string, 1> }`
  - `archer_wars_progress_result` key=playerId: `{ killsDelta: number; lifetimeKills: number; tier: string; tierUp: 0 | 1; nextTierName: string; nextTierAt: number }`

- [ ] **Step 1: Implementation**

```typescript
// src/vscripts/systems/progression.ts
import { TIER_LOCKED_HEROES, nextTierProgress, tierForKills } from "../../common/progression";
import { postJson } from "../lib/httpJson";
import { ScoreTracker } from "../lib/score";
import { e2eEnabled } from "./e2eBots";

const MAX_PLAYER_SLOTS = 24;

interface Profile {
    steamId: string;
    name: string;
    lifetimeKills: number;
    wins: number;
    tier: string;
    unlockedClasses: string[];
}

/**
 * Cross-match progression (design spec 2026-07-05): fetches SteamID-keyed
 * profiles when the match goes live, gates tier-locked class picks
 * server-side, and reports the match outcome once at POST_GAME. Fail-open
 * everywhere: with no backend every player is a zeroed Wood profile and the
 * base 4 archers all work.
 */
export class Progression {
    /** playerId -> profile. Empty until fetchProfiles' response lands. */
    private profiles = new Map<PlayerID, Profile>();
    private reported = false;

    constructor(private readonly score: ScoreTracker) {}

    /** SteamIDs for seated human players (bots/fake clients excluded). */
    private seatedHumans(): { playerId: PlayerID; steamId: string }[] {
        const humans: { playerId: PlayerID; steamId: string }[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (PlayerResource.IsFakeClient(playerId)) continue;
            const steamId = tostring(PlayerResource.GetSteamID(playerId));
            if (steamId === "0") continue;
            humans.push({ playerId, steamId });
        }
        return humans;
    }

    public fetchProfiles(): void {
        const humans = this.seatedHumans();
        if (humans.length === 0) return;
        const steamIds = humans.map(h => h.steamId);
        postJson("/profiles", { steamIds }, result => {
            const profiles = (result as { profiles?: Profile[] } | undefined)?.profiles;
            if (!profiles) return; // fail-open: everyone stays zeroed
            for (const human of humans) {
                for (const profile of profiles) {
                    if (profile.steamId !== human.steamId) continue;
                    this.profiles.set(human.playerId, profile);
                    const unlocks: Record<string, 1> = {};
                    for (const heroName of profile.unlockedClasses) unlocks[heroName] = 1;
                    CustomNetTables.SetTableValue("archer_wars_progress", tostring(human.playerId), {
                        steamId: profile.steamId,
                        tier: profile.tier,
                        lifetimeKills: profile.lifetimeKills,
                        wins: profile.wins,
                        unlocks,
                    });
                }
            }
            print(`[PROG] profiles loaded for ${humans.length} player(s)`);
        });
    }

    /** Server-side unlock gate consulted by ClassSelect before any swap. */
    public isUnlockedFor(playerId: PlayerID, heroName: string): boolean {
        if (TIER_LOCKED_HEROES[heroName] === undefined) return true; // not tier-locked
        const profile = this.profiles.get(playerId);
        if (!profile) return false; // no profile (backend down / bot) => locked
        return profile.unlockedClasses.indexOf(heroName) !== -1;
    }

    public reportMatch(): void {
        if (this.reported) return;
        this.reported = true;

        const humans = this.seatedHumans();
        const isTestMode = IsInToolsMode() || e2eEnabled();
        if (humans.length === 0) return;

        const winnerPlayer = this.score.winner;
        const players = humans.map(h => ({
            steamId: h.steamId,
            name: PlayerResource.GetPlayerName(h.playerId),
            kills: this.score.getKills(h.playerId),
            won: winnerPlayer === h.playerId,
        }));

        const matchIdRaw = tostring(GameRules.Script_GetMatchID());
        const matchId = matchIdRaw !== "0" ? matchIdRaw : `local-${GetSystemTimeString()}-${RandomInt(1000, 9999)}`;

        postJson("/report", { matchId, isTestMode, humanCount: humans.length, players }, result => {
            const results = (result as { results?: { steamId: string; killsDelta: number; lifetimeKills: number; tier: string; tierUp: boolean }[] } | undefined)?.results;
            if (!results) return;
            for (const human of humans) {
                for (const r of results) {
                    if (r.steamId !== human.steamId) continue;
                    const next = nextTierProgress(r.lifetimeKills);
                    CustomNetTables.SetTableValue("archer_wars_progress_result", tostring(human.playerId), {
                        killsDelta: r.killsDelta,
                        lifetimeKills: r.lifetimeKills,
                        tier: r.tier,
                        tierUp: r.tierUp ? 1 : 0,
                        nextTierName: next ? next.next : "",
                        nextTierAt: next ? next.atKills : 0,
                    });
                }
            }
            print(`[PROG] match reported (${players.length} player(s), test=${isTestMode})`);
        });
    }
}
```

NOTE for executor: verify exact declaration names against `@moddota/dota-lua-types` — `PlayerResource.GetSteamID` (returns Uint64) vs `GetSteamAccountID` (uint32): prefer `GetSteamID` string-coerced; if TSTL types make Uint64 unusable, fall back to `tostring(PlayerResource.GetSteamAccountID(playerId))` (account IDs are fine as stable keys). Same for `GameRules.Script_GetMatchID`. Adjust to whatever compiles — the KEY is a stable per-account string.

- [ ] **Step 2: Typecheck**

Run: `bun run build:vscripts`
Expected: compiles clean.

- [ ] **Step 3: Commit**

```bash
git add src/vscripts/systems/progression.ts
git commit --no-gpg-sign -m "feat(progression): profile fetch, POST_GAME report, server-side unlock gate"
```

---

## Task C3: Wire progression into GameMode + ClassSelect + net-table declarations

**Files:**
- Modify: `src/vscripts/GameMode.ts`, `src/vscripts/systems/classSelect.ts`, `src/vscripts/systems/e2eBots.ts`, `src/common/netTables.d.ts`, `game/scripts/custom_net_tables.txt`

**Interfaces:**
- Consumes: C2's `Progression` class; A1's `TIER_LOCKED_HEROES`.
- Produces: `ClassSelect` constructor signature becomes `new ClassSelect(progression: Progression)`; `E2EBots` gains nothing new. Net tables 5 & 6 declared.

- [ ] **Step 1: Declare net tables**

`game/scripts/custom_net_tables.txt` — append inside the block:

```
	"5"		"archer_wars_progress"
	"6"		"archer_wars_progress_result"
```

`src/common/netTables.d.ts` — append inside `CustomNetTableDeclarations`:

```typescript
    /**
     * Player id (stringified) -> cross-match profile, written by
     * `systems/progression.ts#fetchProfiles` once the backend answers.
     * Absent key = zeroed Wood profile (backend down or bot).
     */
    archer_wars_progress: Record<
        string,
        { steamId: string; tier: string; lifetimeKills: number; wins: number; unlocks: Record<string, 1> }
    >;

    /**
     * Player id (stringified) -> post-match progression delta, written by
     * `systems/progression.ts#reportMatch` at POST_GAME. Consumed by the
     * end screen ("+N kills -> X/Y to <tier>").
     */
    archer_wars_progress_result: Record<
        string,
        { killsDelta: number; lifetimeKills: number; tier: string; tierUp: 0 | 1; nextTierName: string; nextTierAt: number }
    >;
```

- [ ] **Step 2: Gate ClassSelect**

`src/vscripts/systems/classSelect.ts` — replace the allowlist check and constructor:

```typescript
import { ALLOWED_ARCHER_HEROES } from "./heroPick";
import { TIER_LOCKED_HEROES } from "../../common/progression";
import type { Progression } from "./progression";

export class ClassSelect {
    private readonly locked = new Set<PlayerID>();

    constructor(private readonly progression: Progression) {
        CustomGameEventManager.RegisterListener("archer_wars_class_select", (_userId, event) =>
            this.onSelect(event.PlayerID, event.heroName),
        );
    }

    public onSelect(playerId: PlayerID, heroName: string): void {
        if (playerId === undefined || playerId === -1) return;
        if (this.locked.has(playerId)) return;

        const isBase = (ALLOWED_ARCHER_HEROES as readonly string[]).includes(heroName);
        const isTierLocked = TIER_LOCKED_HEROES[heroName] !== undefined;
        if (!isBase && !isTierLocked) return; // not an archer at all
        // Server-side tier enforcement — a forged client event cannot pick a
        // class the profile hasn't unlocked (design spec §2).
        if (isTierLocked && !this.progression.isUnlockedFor(playerId, heroName)) {
            print(`ClassSelect: player ${playerId} DENIED locked class '${heroName}'`);
            return;
        }
        // ... rest of onSelect unchanged (lock, swap, net table, event)
```

(`autoPickRandom` unchanged — it only draws from the base 4.)

- [ ] **Step 3: Wire GameMode**

`src/vscripts/GameMode.ts`:

```typescript
import { Progression } from "./systems/progression";
// field order matters: score exists before progression, progression before classSelect
private progression = new Progression(this.score);
private classSelect = new ClassSelect(this.progression);
```

In `OnStateChange()`:

```typescript
if (state === GameState.GAME_IN_PROGRESS) {
    this.progression.fetchProfiles();
    this.e2eBots.start();
}
if (state === GameState.POST_GAME) {
    this.progression.reportMatch();
}
```

- [ ] **Step 4: Typecheck**

Run: `bun run build:vscripts && bun run build:panorama`
Expected: clean (panorama picks up the new net-table declarations without error).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/GameMode.ts src/vscripts/systems/classSelect.ts src/common/netTables.d.ts game/scripts/custom_net_tables.txt
git commit --no-gpg-sign -m "feat(progression): wire fetch/report into game states + server-side tier gate on class picks"
```

---

## Task C4: 3 tier-locked hero classes (KV + ability variants)

**Files:**
- Modify: `game/scripts/npc/npc_heroes_custom.txt`, `game/scripts/npc/npc_abilities_custom.txt`, `src/vscripts/GameMode.ts` is NOT touched (C3 owns it) — variant registration goes in a new file imported from the variants file itself being added to `src/vscripts/abilities/`:
- Create: `src/vscripts/abilities/variants.ts`
- Modify: `src/vscripts/systems/heroPick.ts` (add exported list only — no logic change)

**Interfaces:**
- Consumes: existing ability classes `archer_spread_shot`, `archer_sniper_shot` (check their actual export/registration pattern in `src/vscripts/abilities/archer_spread_shot.ts` before writing variants — they use ModDota's `registerAbility` decorator style; mirror it exactly).
- Produces: hero units `npc_dota_hero_ranger_custom`, `npc_dota_hero_trapper_custom`, `npc_dota_hero_deadeye_custom`; abilities `archer_spread_shot_volley`, `archer_sniper_shot_deadeye`; `export const TIER_LOCKED_HERO_LIST` in heroPick.ts (for HeroPick's post-spawn allow check).

- [ ] **Step 1: heroPick allowlist extension**

`src/vscripts/systems/heroPick.ts` — after `ALLOWED_ARCHER_HEROES`:

```typescript
/** Tier-locked classes (design spec §3) — allowed to EXIST as heroes; pick
 * gating happens in ClassSelect via Progression. HeroPick's post-spawn net
 * must not force-swap them away. */
export const TIER_LOCKED_HERO_LIST = [
    "npc_dota_hero_ranger_custom",
    "npc_dota_hero_trapper_custom",
    "npc_dota_hero_deadeye_custom",
] as const;
```

And in `onNpcSpawned`, change the allow check to:

```typescript
if (
    (ALLOWED_ARCHER_HEROES as readonly string[]).includes(unitName) ||
    (TIER_LOCKED_HERO_LIST as readonly string[]).includes(unitName)
) return;
```

- [ ] **Step 2: Hero KV blocks**

Append to `game/scripts/npc/npc_heroes_custom.txt` before the closing `}` (same stat block as the base 4 — 480 HP / 100 mana / 290 MS):

```
	//=================================================================================================================
	// Ranger — Bronze unlock (design spec §3): wide-fan volley archer
	//=================================================================================================================
	"npc_dota_hero_ranger_custom"
	{
		"override_hero"			"npc_dota_hero_hoodwink"
		"Ability1"				"archer_arrow"
		"Ability2"				"archer_spread_shot_volley"
		"Ability3"				"archer_locate"
		"Ability4"				"archer_fade"
		"Ability5"				"archer_scout_bird"
		"Ability6"				"archer_holy_arrow"
		"AttackDamageMin"		"1"
		"AttackDamageMax"		"1"
		"StatusHealth"			"480"
		"StatusHealthRegen"		"5.0"
		"StatusMana"			"100"
		"StatusManaRegen"		"10.0"
		"MovementSpeed"			"290"
		"AttributePrimary"		"DOTA_ATTRIBUTE_AGILITY"
	}

	//=================================================================================================================
	// Trapper — Gold unlock (design spec §3): mine-field control archer
	//=================================================================================================================
	"npc_dota_hero_trapper_custom"
	{
		"override_hero"			"npc_dota_hero_clinkz"
		"Model"					"models/heroes/clinkz/clinkz.vmdl"
		"Ability1"				"archer_arrow"
		"Ability2"				"archer_explosive_arrow"
		"Ability3"				"archer_locate"
		"Ability4"				"archer_fade"
		"Ability5"				"archer_detonate"
		"Ability6"				"archer_grapple_volley"
		"AttackDamageMin"		"1"
		"AttackDamageMax"		"1"
		"StatusHealth"			"480"
		"StatusHealthRegen"		"5.0"
		"StatusMana"			"100"
		"StatusManaRegen"		"10.0"
		"MovementSpeed"			"290"
		"AttributePrimary"		"DOTA_ATTRIBUTE_AGILITY"
	}

	//=================================================================================================================
	// Deadeye — Diamond unlock (design spec §3): extreme-range sniper archer
	//=================================================================================================================
	"npc_dota_hero_deadeye_custom"
	{
		"override_hero"			"npc_dota_hero_sniper"
		"Ability1"				"archer_arrow"
		"Ability2"				"archer_sniper_shot_deadeye"
		"Ability3"				"archer_locate"
		"Ability4"				"archer_fade"
		"Ability5"				"archer_scout_bird"
		"Ability6"				"archer_holy_arrow"
		"AttackDamageMin"		"1"
		"AttackDamageMax"		"1"
		"StatusHealth"			"480"
		"StatusHealthRegen"		"5.0"
		"StatusMana"			"100"
		"StatusManaRegen"		"10.0"
		"MovementSpeed"			"290"
		"AttributePrimary"		"DOTA_ATTRIBUTE_AGILITY"
	}
```

(Executor: check whether the existing 4 blocks carry a `"Model"` key — mirror whatever the working blocks do; the trapper `Model` line above is only needed if clinkz reuse without it renders wrong, drop it if the base blocks don't set Model.)

- [ ] **Step 3: Ability variant KV blocks**

Append to `game/scripts/npc/npc_abilities_custom.txt` (inside the root block, after `archer_sniper_shot`):

```
	// Ranger W (Bronze class): Spread Shot variant — wider fan, more arrows,
	// less per-arrow damage. Same ScriptFile; the TS class is re-registered
	// under this name in src/vscripts/abilities/variants.ts.
	"archer_spread_shot_volley"
	{
		"BaseClass"						"ability_lua"
		"ScriptFile"					"abilities/variants"
		"AbilityBehavior"				"DOTA_ABILITY_BEHAVIOR_POINT | DOTA_ABILITY_BEHAVIOR_IGNORE_BACKSWING"
		"AbilityUnitTargetTeam"			"DOTA_UNIT_TARGET_TEAM_ENEMY"
		"AbilityUnitTargetType"			"DOTA_UNIT_TARGET_HERO"
		"AbilityTextureName"			"windrunner_powershot"
		"AbilityCastRange"				"1100"
		"AbilityCastPoint"				"0.3"
		"AbilityCooldown"				"7"
		"AbilityManaCost"				"80 90 100 110"
		"MaxLevel"						"4"
		"AbilityValues"
		{
			"damage"					"110 160 210 260"
			"speed"						"1600"
			"range"						"1100"
		}
	}

	// Deadeye W (Diamond class): Sniper Shot variant — the "big range arrow";
	// hits from over a screen away, slow cooldown.
	"archer_sniper_shot_deadeye"
	{
		"BaseClass"						"ability_lua"
		"ScriptFile"					"abilities/variants"
		"AbilityBehavior"				"DOTA_ABILITY_BEHAVIOR_POINT | DOTA_ABILITY_BEHAVIOR_IGNORE_BACKSWING"
		"AbilityUnitTargetTeam"			"DOTA_UNIT_TARGET_TEAM_ENEMY"
		"AbilityUnitTargetType"			"DOTA_UNIT_TARGET_HERO"
		"AbilityTextureName"			"mirana_arrow"
		"AbilityCastRange"				"3600"
		"AbilityCastPoint"				"0.5"
		"AbilityCooldown"				"14"
		"AbilityManaCost"				"120 130 140 150"
		"MaxLevel"						"4"
		"AbilityValues"
		{
			"damage"					"240 360 480 600"
			"speed"						"2600"
			"range"						"3600"
		}
	}
```

- [ ] **Step 4: TS variant registration**

```typescript
// src/vscripts/abilities/variants.ts
/**
 * Tier-class ability variants (design spec §3): KV-retuned versions of
 * existing abilities. Dota resolves `ability_lua` by looking up a Lua class
 * with the ability's own name inside its ScriptFile, so each variant is a
 * subclass re-registered under the variant name — the behavior code is
 * inherited unchanged; only AbilityValues (KV) differ.
 */
import { registerAbility } from "../lib/dota_ts_adapter";
import { archer_spread_shot } from "./archer_spread_shot";
import { archer_sniper_shot } from "./archer_sniper_shot";

@registerAbility()
export class archer_spread_shot_volley extends archer_spread_shot {}

@registerAbility()
export class archer_sniper_shot_deadeye extends archer_sniper_shot {}
```

(Executor: FIRST open `src/vscripts/abilities/archer_spread_shot.ts` — confirm the class is exported and what the register helper import path is (`../lib/dota_ts_adapter` is the ModDota template default). If classes aren't exported, export them. Mirror exactly.)

- [ ] **Step 5: Reachability import**

The plan keeps GameMode.ts owned by C3 — so make variants reachable via an existing ability file instead: append to the BOTTOM of `src/vscripts/abilities/archer_sniper_shot.ts`:

```typescript
// Side-effect: tier-class variants subclass this ability — importing here
// keeps them reachable from the TSTL entry point without touching GameMode.
import "./variants";
```

(If this creates a circular import that TSTL rejects, fall back to adding `import "./abilities/variants";` in GameMode.ts AFTER C3 has merged — coordinate, do not edit GameMode in parallel.)

- [ ] **Step 6: Build + commit**

Run: `bun run build:vscripts`
Expected: clean; `variants.lua` emitted under `game/scripts/vscripts/abilities/`.

```bash
git add game/scripts/npc/ src/vscripts/abilities/ src/vscripts/systems/heroPick.ts
git commit --no-gpg-sign -m "feat(classes): Ranger/Trapper/Deadeye tier-locked archers with variant kits"
```

---

## Task D1: Class-select overlay — 7 cards with tier locks

**Files:**
- Modify: `content/panorama/layout/custom_game/hud.xml`, `src/panorama/classSelect.ts`, `content/panorama/styles/custom_game/classSelect.css`

**Interfaces:**
- Consumes: `archer_wars_progress` net table (shape from C3's declaration; may be ABSENT — treat absent as everything-locked-except-base), existing lock flow (event + `archer_wars_class` net table).
- Produces: three new cards `ClassCardRanger`, `ClassCardTrapper`, `ClassCardDeadeye` with `ClassSelect__Card_Locked` styling.

- [ ] **Step 1: hud.xml — add 3 cards** inside `ClassSelect__Cards` after the Demolitionist card:

```xml
                <Panel id="ClassCardRanger" class="ClassSelect__Card ClassSelect__Card_Tier" hittest="true">
                    <DOTAHeroImage class="ClassSelect__Portrait" heroname="npc_dota_hero_hoodwink" heroimagestyle="landscape" hittest="false" />
                    <Label class="ClassSelect__Name" text="Ranger" hittest="false" />
                    <Label class="ClassSelect__Blurb" text="Volley — wide fan of arrows. Scout Bird recon. Holy Arrow comet ultimate." hittest="false" />
                    <Panel class="ClassSelect__LockOverlay" hittest="false">
                        <Label class="ClassSelect__LockText" text="Unlock at Bronze — 25 lifetime kills" hittest="false" />
                        <Label id="ClassCardRangerProgress" class="ClassSelect__LockProgress" text="" hittest="false" />
                    </Panel>
                </Panel>
                <Panel id="ClassCardTrapper" class="ClassSelect__Card ClassSelect__Card_Tier" hittest="true">
                    <DOTAHeroImage class="ClassSelect__Portrait" heroname="npc_dota_hero_clinkz" heroimagestyle="landscape" hittest="false" />
                    <Label class="ClassSelect__Name" text="Trapper" hittest="false" />
                    <Label class="ClassSelect__Blurb" text="Mine fields + remote Detonate + Grapple Volley. Area-denial archer." hittest="false" />
                    <Panel class="ClassSelect__LockOverlay" hittest="false">
                        <Label class="ClassSelect__LockText" text="Unlock at Gold — 200 lifetime kills" hittest="false" />
                        <Label id="ClassCardTrapperProgress" class="ClassSelect__LockProgress" text="" hittest="false" />
                    </Panel>
                </Panel>
                <Panel id="ClassCardDeadeye" class="ClassSelect__Card ClassSelect__Card_Tier" hittest="true">
                    <DOTAHeroImage class="ClassSelect__Portrait" heroname="npc_dota_hero_sniper" heroimagestyle="landscape" hittest="false" />
                    <Label class="ClassSelect__Name" text="Deadeye" hittest="false" />
                    <Label class="ClassSelect__Blurb" text="Extreme-range arrow — strike from beyond the fog. Diamond-tier marksman." hittest="false" />
                    <Panel class="ClassSelect__LockOverlay" hittest="false">
                        <Label class="ClassSelect__LockText" text="Unlock at Diamond — 500 lifetime kills" hittest="false" />
                        <Label id="ClassCardDeadeyeProgress" class="ClassSelect__LockProgress" text="" hittest="false" />
                    </Panel>
                </Panel>
```

- [ ] **Step 2: classSelect.ts — extend CARDS + lock logic** (keep existing lock/hide machinery; net-table listener is the proven load-bearing hide path — do NOT remove it):

Add after the existing `CARDS` map:

```typescript
    // Tier-locked cards: heroName + panel-id of the progress label.
    const TIER_CARDS: { [panelId: string]: { heroName: string; atKills: number; progressLabelId: string } } = {
        ClassCardRanger: { heroName: "npc_dota_hero_ranger_custom", atKills: 25, progressLabelId: "ClassCardRangerProgress" },
        ClassCardTrapper: { heroName: "npc_dota_hero_trapper_custom", atKills: 200, progressLabelId: "ClassCardTrapperProgress" },
        ClassCardDeadeye: { heroName: "npc_dota_hero_deadeye_custom", atKills: 500, progressLabelId: "ClassCardDeadeyeProgress" },
    };

    function myProgress(): { lifetimeKills: number; unlocks: Record<string, 1> } | undefined {
        const entry = CustomNetTables.GetTableValue("archer_wars_progress", String(Players.GetLocalPlayer()));
        if (!entry) return undefined;
        return { lifetimeKills: entry.lifetimeKills, unlocks: entry.unlocks || {} };
    }

    function refreshTierCards(): void {
        const progress = myProgress();
        for (const panelId of Object.keys(TIER_CARDS)) {
            const card = $("#" + panelId);
            if (!card) continue;
            const meta = TIER_CARDS[panelId];
            const unlocked = !!(progress && progress.unlocks[meta.heroName]);
            card.SetHasClass("ClassSelect__Card_Locked", !unlocked);
            const label = $("#" + meta.progressLabelId) as LabelPanel | null;
            if (label) {
                label.text = unlocked ? "" : `Your lifetime kills: ${progress ? progress.lifetimeKills : 0} / ${meta.atKills}`;
            }
        }
    }

    for (const panelId of Object.keys(TIER_CARDS)) {
        const card = $("#" + panelId);
        if (!card) continue;
        card.SetPanelEvent("onactivate", () => {
            if (locked) return;
            const meta = TIER_CARDS[panelId];
            const progress = myProgress();
            if (!progress || !progress.unlocks[meta.heroName]) return; // locked: click is inert (server would deny anyway)
            GameEvents.SendCustomGameEventToServer("archer_wars_class_select", { heroName: meta.heroName });
        });
    }

    CustomNetTables.SubscribeNetTableListener("archer_wars_progress", () => refreshTierCards());
    refreshTierCards();
```

- [ ] **Step 3: classSelect.css — locked styling** (append):

```css
.ClassSelect__Card_Locked {
    saturation: 0.25;
    brightness: 0.55;
}

.ClassSelect__Card_Locked:hover {
    pre-transform-scale2d: 1; /* no hover pop on locked cards */
}

.ClassSelect__LockOverlay {
    width: 100%;
    flow-children: down;
    horizontal-align: center;
    margin-top: 6px;
    visibility: collapse;
}

.ClassSelect__Card_Locked .ClassSelect__LockOverlay {
    visibility: visible;
}

.ClassSelect__LockText {
    horizontal-align: center;
    color: #e8c15a;
    font-size: 14px;
    font-weight: bold;
}

.ClassSelect__LockProgress {
    horizontal-align: center;
    color: #cccccc;
    font-size: 13px;
}
```

(Executor: card width is 230px in the existing CSS with 7 cards that overflows 1280px — check `.ClassSelect__Cards`/`.ClassSelect__Card` in the existing file and shrink card width to ~170px or make two rows via `flow-children: right-wrap;` + fixed container width. Screenshot in Task F1 is the acceptance check.)

- [ ] **Step 4: Build + commit**

Run: `bun run build:panorama`
Expected: clean.

```bash
git add content/panorama/layout/custom_game/hud.xml src/panorama/classSelect.ts content/panorama/styles/custom_game/classSelect.css
git commit --no-gpg-sign -m "feat(ui): tier-locked Ranger/Trapper/Deadeye cards on class-select overlay"
```

---

## Task D2: Tier badge on killboard + progress line on end screen

**Files:**
- Modify: `src/panorama/killboard.ts`, `content/panorama/styles/custom_game/killboard.css`, `src/panorama/endScreen.ts`, `content/panorama/layout/custom_game/hud.xml` is owned by D1 — end-screen label is created PROGRAMMATICALLY here instead (`$.CreatePanel`), no XML edit.

**Interfaces:**
- Consumes: `archer_wars_progress` + `archer_wars_progress_result` net tables (C3 shapes).
- Produces: visual only.

- [ ] **Step 1: killboard.ts — tier chip** inside `render()`'s row loop after the hero image:

```typescript
            const progressEntry = CustomNetTables.GetTableValue("archer_wars_progress", String(playerId));
            if (progressEntry) {
                const badge = $.CreatePanel("Label", row, "KillboardTier" + playerId);
                badge.AddClass("Killboard__TierBadge");
                badge.AddClass("Killboard__TierBadge_" + progressEntry.tier);
                (badge as LabelPanel).text = progressEntry.tier.substring(0, 1); // W/B/S/G/D chip
            }
```

And subscribe once near the other listeners: `CustomNetTables.SubscribeNetTableListener("archer_wars_progress", () => render());`

- [ ] **Step 2: killboard.css — badge colors** (append):

```css
.Killboard__TierBadge {
    width: 18px;
    height: 18px;
    margin-left: 4px;
    text-align: center;
    font-size: 12px;
    font-weight: bold;
    border-radius: 9px;
    color: #111111;
}
.Killboard__TierBadge_Wood { background-color: #8d6e63; }
.Killboard__TierBadge_Bronze { background-color: #cd7f32; }
.Killboard__TierBadge_Silver { background-color: #c0c0c0; }
.Killboard__TierBadge_Gold { background-color: #e8c15a; }
.Killboard__TierBadge_Diamond { background-color: #7fd4ff; }
```

- [ ] **Step 3: endScreen.ts — progress line** in `showEndScreen()` before `panel!.visible = true;`:

```typescript
        // Cross-match progression delta for the LOCAL player (absent when the
        // match was unranked or the backend was down — show nothing then).
        const localId = Players.GetLocalPlayer();
        const delta = CustomNetTables.GetTableValue("archer_wars_progress_result", String(localId));
        if (delta && delta.killsDelta > 0) {
            const line = $.CreatePanel("Label", panel!, "EndScreenProgress");
            line.AddClass("EndScreen__Progress");
            const toNext =
                delta.nextTierName !== ""
                    ? ` — ${delta.lifetimeKills}/${delta.nextTierAt} to ${delta.nextTierName}`
                    : "";
            (line as LabelPanel).text =
                `+${delta.killsDelta} lifetime kills (${delta.tier}${delta.tierUp === 1 ? " — TIER UP!" : ""})${toNext}`;
        }
```

NOTE: the result net table is written asynchronously after POST_GAME (HTTP round-trip) — also subscribe so a late write still lands:

```typescript
    CustomNetTables.SubscribeNetTableListener("archer_wars_progress_result", () => {
        if (Game.GetState() === DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME && !$("#EndScreenProgress")) {
            showEndScreen();
        }
    });
```

(Guard against duplicate label: `if (!$("#EndScreenProgress"))` before CreatePanel — add that check around the CreatePanel above too.)

Add to `content/panorama/styles/custom_game/endScreen.css` (this file is owned by D2):

```css
.EndScreen__Progress {
    horizontal-align: center;
    margin-top: 14px;
    color: #e8c15a;
    font-size: 22px;
}
```

- [ ] **Step 4: Build + commit**

Run: `bun run build:panorama`
Expected: clean.

```bash
git add src/panorama/killboard.ts src/panorama/endScreen.ts content/panorama/styles/custom_game/killboard.css content/panorama/styles/custom_game/endScreen.css
git commit --no-gpg-sign -m "feat(ui): tier badges on killboard + post-match progression line on end screen"
```

---

## Task E1 (OPERATOR — VM): extract text-DMX seed from the template map

- [ ] On the VM, locate the addon map: `C:\aw\archer-wars\content\maps\*.vmap` (or `content\dota_addons` junction path).
- [ ] `& "C:\steamcmd\steamapps\common\dota 2 beta\game\bin\win64\dmxconvert.exe" -i <map>.vmap -o seed.vmap.txt -oe keyvalues2`
- [ ] scp `seed.vmap.txt` down; commit under `mapgen/seed/seed.vmap.txt` (repo root `mapgen/` dir).
- [ ] Note its top-level element structure (CMapRootElement / world children) in `mapgen/NOTES.md` for Task E2's executor.

## Task E2: `mapgen/genmap.py` — parse, transform, re-emit keyvalues2 vmap

**Files:**
- Create: `mapgen/genmap.py`, `mapgen/datamodel.py` (vendored from Artfunkel/BlenderSourceTools, license header kept), `mapgen/test_genmap.py`, `mapgen/NOTES.md`

**Interfaces:**
- Consumes: `mapgen/seed/seed.vmap.txt` (Task E1). If E1 hasn't landed, develop against a minimal hand-written keyvalues2 fixture committed as `mapgen/seed/fixture.vmap.txt` and mark the task blocked-on-E1 for the real seed.
- Produces: CLI `python3 mapgen/genmap.py --seed mapgen/seed/seed.vmap.txt --out arena.vmap.txt --spawns 10 --radius 3000` → text vmap with 10 `info_player_start_dota` entities placed in a radial ring (evenly spaced angles), preserving everything else in the seed byte-faithfully.

- [ ] **Step 1: Vendor datamodel.py** from https://github.com/Artfunkel/BlenderSourceTools (`io_scene_valvesource/datamodel.py`), keep its license notice. Verify import: `python3 -c "import sys; sys.path.insert(0, 'mapgen'); import datamodel; print('ok')"`.

- [ ] **Step 2: Failing test**

```python
# mapgen/test_genmap.py — run: python3 mapgen/test_genmap.py
import subprocess, sys, os, math

HERE = os.path.dirname(os.path.abspath(__file__))
SEED = os.path.join(HERE, "seed", "seed.vmap.txt")
if not os.path.exists(SEED):
    SEED = os.path.join(HERE, "seed", "fixture.vmap.txt")
OUT = os.path.join(HERE, "out_test.vmap.txt")

subprocess.check_call([sys.executable, os.path.join(HERE, "genmap.py"),
                       "--seed", SEED, "--out", OUT, "--spawns", "10", "--radius", "3000"])

text = open(OUT, encoding="utf-8").read()
count = text.count("info_player_start_dota")
assert count >= 10, f"expected >=10 spawn entities, found {count}"
print("OK: 10 radial spawns present")
```

Run: `python3 mapgen/test_genmap.py` → fails (genmap.py missing).

- [ ] **Step 3: Implement genmap.py**

```python
#!/usr/bin/env python3
"""Archer Wars arena generator (design spec §5, pipeline step 3).

Reads a keyvalues2 (text) .vmap seed exported by Hammer/dmxconvert, places N
spawn entities in a radial ring, writes keyvalues2 back out. The output is
converted to binary v4 with dmxconvert and compiled with resourcecompiler on
the VM (Tasks E1/E3) — this script never needs Dota installed.
"""
import argparse
import math
import os
import sys
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import datamodel  # vendored: Artfunkel/BlenderSourceTools (see file header)


def find_world(dm):
    """CMapRootElement -> 'world' attribute (CMapWorld). See mapgen/NOTES.md."""
    root = dm.root
    world = root.get("world")
    if world is None:
        raise SystemExit("seed has no root 'world' element — wrong file?")
    return world


def make_spawn(dm, x, y, z, index):
    ent = dm.add_element(f"aw_spawn_{index}", "CMapEntity", id=uuid.uuid4())
    # Minimal CMapEntity attribute set — copy the exact attribute names from
    # an existing entity in the seed (NOTES.md documents them); the crucial
    # parts are origin and the entity_properties targetname/classname.
    ent["origin"] = datamodel.Vector3([x, y, z])
    ent["angles"] = datamodel.QAngle([0, (index * 36) % 360, 0])
    ent["scales"] = datamodel.Vector3([1, 1, 1])
    props = dm.add_element(f"aw_spawn_props_{index}", "EditGameClassProps", id=uuid.uuid4())
    props["classname"] = "info_player_start_dota"
    ent["entity_properties"] = props
    return ent


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--spawns", type=int, default=10)
    ap.add_argument("--radius", type=float, default=3000.0)
    args = ap.parse_args()

    dm = datamodel.load(args.seed)
    world = find_world(dm)
    children = world.get("children")
    if children is None:
        raise SystemExit("world has no children array")

    for i in range(args.spawns):
        angle = (2 * math.pi / args.spawns) * i
        x = args.radius * math.cos(angle)
        y = args.radius * math.sin(angle)
        children.append(make_spawn(dm, x, y, 128.0, i))

    dm.write(args.out, "keyvalues2", 4)
    print(f"wrote {args.out}: {args.spawns} spawns at r={args.radius}")


if __name__ == "__main__":
    main()
```

(Executor: the element/attribute names above (`CMapEntity`, `EditGameClassProps`, `origin`, `children`) are the documented Source-2 vmap conventions but MUST be verified against the actual seed text — open `seed.vmap.txt`, find an existing entity, and mirror its exact element class names + attribute sets. Update NOTES.md with what you find. The test only asserts output validity textually; Task E3's resourcecompiler run is the true gate.)

- [ ] **Step 4: Test passes** — `python3 mapgen/test_genmap.py` → `OK`.

- [ ] **Step 5: Commit**

```bash
git add mapgen/
git commit --no-gpg-sign -m "feat(mapgen): keyvalues2 vmap transformer — radial FFA spawn ring from Hammer seed"
```

---

## Task E3 (OPERATOR — VM): round-trip compile + load smoke

- [ ] `python3 mapgen/genmap.py --seed mapgen/seed/seed.vmap.txt --out arena_gen.vmap.txt --spawns 10 --radius 3000` (VM has Python; if not, run locally — pure text transform is Mac-allowed since it's not a build).
- [ ] `dmxconvert.exe -i arena_gen.vmap.txt -o content\...\maps\arena_gen.vmap -ie keyvalues2 -oe binary 4` (exact flags: `dmxconvert -help` on VM).
- [ ] `resourcecompiler.exe -i "content\dota_addons\archer_wars\maps\arena_gen.vmap"` → expect `1 compiled, 0 failed`.
- [ ] Smoke: launch tools mode with `+dota_launch_custom_game archer_wars arena_gen`, verify map loads + heroes spawn on the ring (screenshot evidence).
- [ ] If compile fails: diff the generated text against the seed for schema drift; iterate E2.

---

## Task F1 (OPERATOR — primary session): end-to-end integration smoke

- [ ] Fill real dev URL + secret into `src/vscripts/lib/statsConfig.ts` (from B3) if C1 left placeholders.
- [ ] Add `[PROG]`-marker scan to `scripts/vm-smoke.ps1` result sections:

```powershell
  "--- PROGRESSION ---" | Add-Content $result
  ($lines | Select-String -Pattern "\[PROG\]" | ForEach-Object { $_.Line }) | Add-Content $result
```

- [ ] Full VM build (tstl + tsc) + smoke run. PASS criteria:
  - `[PROG] profiles loaded` marker present (test client has a real SteamID in tools mode; if `seatedHumans()` filters everyone out because bots are fake clients and the tools client has steamId 0, relax: in `IsInToolsMode()`, fall back to `steamId = "tools-" + playerId` so the loop is exercised — note this in code).
  - `[PROG] match reported` present; Convex dashboard shows a `matches` row + `players` rows.
  - Duplicate-run idempotency: second smoke with same matchId string → no double counting (verify player row unchanged when matchId collides; local- matchIds are unique per run, so verify via curl replay instead).
  - Screenshot: class-select overlay shows 7 cards, 3 dimmed/locked with progress text.
- [ ] Commit smoke script change; update `docs/superpowers/plans/…` checkboxes; PR.

---

## Execution notes (parallel team)

Dependency graph:

```
A1 ──┬─▶ B1 ─▶ B2 ─▶ B3(op)
     ├─▶ C1 ─▶ C2 ─▶ C3 ─▶ F1(op)
     ├─▶ C4 ────────────┘
     └─▶ D1, D2 ────────┘
E1(op) ─▶ E2 ─▶ E3(op)
```

- Parallel wave 1: A1 alone (fast, everything imports it).
- Parallel wave 2: B1+B2 | C1+C2 | C4 | D1 | D2 | E2(fixture mode) — six independent lanes, worktree isolation each (shared-file ownership per Global Constraints prevents conflicts).
- Wave 3: C3 (touches shared files, single lane), B3/E1/E3/F1 operator steps in the primary session.

## Self-review (done at authoring)

- Spec coverage: backend (§1→B1-B3), gate (§"Decisions"4→B1 model + C2 isTestMode), game side (§2→C1-C3), classes (§3→C4+A1), UI (§4→D1-D2), map (§5→E1-E3), testing (§6→A1/B1/B2 tests + F1), error handling (§"Error handling"→C1 fail-open + B2 idempotency). No gaps.
- Placeholders: statsConfig values are intentionally operator-supplied (B3) — flagged inline, not a TBD.
- Type consistency: `Progression.isUnlockedFor(playerId, heroName)` used by C3 matches C2; net-table shapes in C2 writes = C3 declarations = D1/D2 reads; wire contract in B2 = C2 parse shapes.
