# Bot Engine Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Bots with host-selectable difficulty (Easy/Medium/Hard/Unfair) that behave like human players — lead and miss shots, dodge arrows, use their class kit, shop, kite, retreat — replacing the crude e2e think loop with one engine that serves both e2e smoke mode and real-match fill mode.

**Architecture:** Layered FSM per bot (`SHOP/HUNT/ENGAGE/RETREAT` + reflex dodge layer that can interrupt). All decision math lives in pure, vitest-tested modules under `src/vscripts/bots/` (plain `{x,y}` vectors, injected RNG, zero Dota API). Engine-facing layers (`perception`, `botAgent`, `botEngine`) translate world state to plain data and decisions to hero orders. Every arrow ability registers its projectile in a shared threat registry — that's how bots "see" incoming arrows (no engine API enumerates projectiles from Lua).

**Tech Stack:** TypeScript → Lua via typescript-to-lua (tstl), `@moddota/dota-lua-types` 4.38.x, vitest for pure libs, bun as runner.

**Spec:** `docs/superpowers/specs/2026-07-05-bot-engine-design.md` — read it first.

## Global Constraints

- **Purity rule:** files `vec.ts`, `difficulty.ts`, `persona.ts`, `arrowTracker.ts`, `aim.ts`, `dodge.ts`, `targetSelect.ts`, `shopBrain.ts`, `kits/*` must NOT reference any Dota global (`Vector`, `GameRules`, `PlayerResource`, `RandomFloat`, …). Plain data in, decisions out. RNG is always an injected `() => number` (uniform [0,1)).
- **Dual compilation:** pure files compile under both tstl (Lua) and vitest (node). Stick to `Math.*`, `Map`, arrays, interfaces — the existing `lib/score.ts` pattern.
- **Tests location:** `src/vscripts/bots/__tests__/*.test.ts`. `src/vscripts/tsconfig.json` already excludes `**/__tests__/**` from Lua emit; Task 1 adds the directory to vitest's include.
- **Bots never drive human heroes:** every order path guards on `PlayerResource.IsFakeClient(playerId)` (enforced at roster build in `e2eBots.assignClasses`/`driveWithEngine` — agents are only ever constructed for fake clients).
- **Difficulty values verbatim from spec:** Easy/Medium/Hard/Unfair = aim σ 12/7/3/1 deg, reaction 600/400/250/150 ms, dodge 20/45/75/90 %, retreat HP 15/25/35 % (Unfair dynamic).
- **New convar:** `archer_wars_bot_difficulty` int 0–3, default 1 (Medium). Existing convars (`archer_wars_e2e`, `archer_wars_e2e_kills`, `archer_wars_fill_bots`) unchanged.
- **Commit after every task.** Run `bun run test` (whole suite) before each commit; engine tasks also run `bun run build:vscripts`.
- Working directory: repo root of the `bot-engine` worktree. Branch: `worktree-bot-engine`.

---

### Task 1: vitest include + `vec.ts` (pure 2D vector math)

**Files:**
- Modify: `vitest.config.ts`
- Create: `src/vscripts/bots/vec.ts`
- Test: `src/vscripts/bots/__tests__/vec.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces (used by every later task):
  - `interface Vec2 { x: number; y: number }`
  - `vec(x, y): Vec2`, `add(a, b): Vec2`, `sub(a, b): Vec2`, `scale(a, s): Vec2`
  - `len(a): number`, `dist(a, b): number`, `dot(a, b): number`, `cross(a, b): number`
  - `normalize(a): Vec2` (zero vector → `{x: 1, y: 0}`)
  - `perp(a, side: 1 | -1): Vec2` (side 1 → `{-y, x}`)
  - `rotate(a, radians): Vec2`

- [ ] **Step 1: Extend vitest include**

Replace the `include` line in `vitest.config.ts`:

```ts
import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [
      "src/vscripts/lib/__tests__/**/*.test.ts",
      "src/vscripts/bots/__tests__/**/*.test.ts",
    ],
  },
});
```

- [ ] **Step 2: Write the failing test**

Create `src/vscripts/bots/__tests__/vec.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { add, cross, dist, dot, len, normalize, perp, rotate, scale, sub, vec } from "../vec";

describe("vec", () => {
  it("adds, subtracts, scales", () => {
    expect(add(vec(1, 2), vec(3, 4))).toEqual({ x: 4, y: 6 });
    expect(sub(vec(3, 4), vec(1, 2))).toEqual({ x: 2, y: 2 });
    expect(scale(vec(1, -2), 3)).toEqual({ x: 3, y: -6 });
  });

  it("computes length and distance", () => {
    expect(len(vec(3, 4))).toBe(5);
    expect(dist(vec(1, 1), vec(4, 5))).toBe(5);
  });

  it("dot and cross products", () => {
    expect(dot(vec(1, 2), vec(3, 4))).toBe(11);
    expect(cross(vec(1, 0), vec(0, 1))).toBe(1);
    expect(cross(vec(0, 1), vec(1, 0))).toBe(-1);
  });

  it("normalizes, zero vector falls back to +x", () => {
    expect(normalize(vec(0, 5))).toEqual({ x: 0, y: 1 });
    expect(normalize(vec(0, 0))).toEqual({ x: 1, y: 0 });
  });

  it("perpendicular by side", () => {
    expect(perp(vec(1, 0), 1)).toEqual({ x: -0, y: 1 });
    expect(perp(vec(1, 0), -1)).toEqual({ x: 0, y: -1 });
  });

  it("rotates", () => {
    const r = rotate(vec(1, 0), Math.PI / 2);
    expect(r.x).toBeCloseTo(0, 10);
    expect(r.y).toBeCloseTo(1, 10);
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/vec.test.ts`
Expected: FAIL — cannot resolve `../vec`.

- [ ] **Step 4: Write implementation**

Create `src/vscripts/bots/vec.ts`:

```ts
/**
 * Plain 2D vector math for the bot engine's pure decision layers.
 *
 * Deliberately NOT the engine's `Vector` userdata — these are plain objects
 * so aim/dodge/target logic runs under vitest with no Dota runtime. The
 * engine-facing layers (`botAgent`/`perception`) convert at the boundary.
 */
export interface Vec2 {
    x: number;
    y: number;
}

export function vec(x: number, y: number): Vec2 {
    return { x, y };
}

export function add(a: Vec2, b: Vec2): Vec2 {
    return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
    return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(a: Vec2, s: number): Vec2 {
    return { x: a.x * s, y: a.y * s };
}

export function len(a: Vec2): number {
    return Math.sqrt(a.x * a.x + a.y * a.y);
}

export function dist(a: Vec2, b: Vec2): number {
    return len(sub(a, b));
}

export function dot(a: Vec2, b: Vec2): number {
    return a.x * b.x + a.y * b.y;
}

/** 2D cross product (z component). Positive = b is counter-clockwise of a. */
export function cross(a: Vec2, b: Vec2): number {
    return a.x * b.y - a.y * b.x;
}

/** Unit vector; the zero vector falls back to +x so callers never divide by 0. */
export function normalize(a: Vec2): Vec2 {
    const l = len(a);
    if (l === 0) return { x: 1, y: 0 };
    return { x: a.x / l, y: a.y / l };
}

/** Perpendicular: side 1 rotates +90° (counter-clockwise), -1 rotates -90°. */
export function perp(a: Vec2, side: 1 | -1): Vec2 {
    return side === 1 ? { x: -a.y, y: a.x } : { x: a.y, y: -a.x };
}

export function rotate(a: Vec2, radians: number): Vec2 {
    const c = Math.cos(radians);
    const s = Math.sin(radians);
    return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/vec.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 6: Run whole suite + commit**

```bash
bun run test
git add vitest.config.ts src/vscripts/bots/vec.ts src/vscripts/bots/__tests__/vec.test.ts
git commit -m "feat(bots): pure Vec2 math lib + vitest coverage for bots dir"
```

---

### Task 2: `difficulty.ts` — tier tables, convar map, chat parse

**Files:**
- Create: `src/vscripts/bots/difficulty.ts`
- Test: `src/vscripts/bots/__tests__/difficulty.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `type BotDifficulty = "easy" | "medium" | "hard" | "unfair"`
  - `const DIFFICULTY_ORDER: readonly BotDifficulty[]` (index = convar value)
  - `interface DifficultyParams { name: BotDifficulty; aimErrorSigmaDeg: number; leadPrediction: "none" | "linear" | "jitter"; reactionMs: number; dodgeChance: number; fadeRule: "never" | "lowHp" | "bigThreat" | "optimal"; kitTier: 0 | 1 | 2 | 3; shoppingTier: "none" | "basic" | "full"; locateRule: "never" | "offCooldown" | "noVisibleEnemy" | "hunting"; retreatHpPct: number; dynamicRetreat: boolean }`
  - `const DIFFICULTY_TIERS: Record<BotDifficulty, DifficultyParams>`
  - `const E2E_SMOKE_PROFILE: DifficultyParams` (deterministic smoke profile)
  - `difficultyFromConvar(value: number): DifficultyParams` (clamps to 0..3)
  - `parseDifficultyCommand(text: string): BotDifficulty | undefined`

- [ ] **Step 1: Write the failing test**

Create `src/vscripts/bots/__tests__/difficulty.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_ORDER,
  DIFFICULTY_TIERS,
  E2E_SMOKE_PROFILE,
  difficultyFromConvar,
  parseDifficultyCommand,
} from "../difficulty";

describe("difficulty tiers", () => {
  it("defines exactly the four spec tiers in convar order", () => {
    expect(DIFFICULTY_ORDER).toEqual(["easy", "medium", "hard", "unfair"]);
  });

  it("matches the spec table verbatim", () => {
    expect(DIFFICULTY_TIERS.easy.aimErrorSigmaDeg).toBe(12);
    expect(DIFFICULTY_TIERS.medium.aimErrorSigmaDeg).toBe(7);
    expect(DIFFICULTY_TIERS.hard.aimErrorSigmaDeg).toBe(3);
    expect(DIFFICULTY_TIERS.unfair.aimErrorSigmaDeg).toBe(1);
    expect(DIFFICULTY_TIERS.easy.reactionMs).toBe(600);
    expect(DIFFICULTY_TIERS.unfair.reactionMs).toBe(150);
    expect(DIFFICULTY_TIERS.easy.dodgeChance).toBeCloseTo(0.2);
    expect(DIFFICULTY_TIERS.unfair.dodgeChance).toBeCloseTo(0.9);
    expect(DIFFICULTY_TIERS.hard.retreatHpPct).toBeCloseTo(0.35);
    expect(DIFFICULTY_TIERS.unfair.dynamicRetreat).toBe(true);
    expect(DIFFICULTY_TIERS.easy.shoppingTier).toBe("none");
    expect(DIFFICULTY_TIERS.medium.shoppingTier).toBe("basic");
    expect(DIFFICULTY_TIERS.hard.shoppingTier).toBe("full");
  });

  it("gets strictly better tier over tier", () => {
    for (let i = 1; i < DIFFICULTY_ORDER.length; i++) {
      const lower = DIFFICULTY_TIERS[DIFFICULTY_ORDER[i - 1]];
      const higher = DIFFICULTY_TIERS[DIFFICULTY_ORDER[i]];
      expect(higher.aimErrorSigmaDeg).toBeLessThan(lower.aimErrorSigmaDeg);
      expect(higher.reactionMs).toBeLessThan(lower.reactionMs);
      expect(higher.dodgeChance).toBeGreaterThan(lower.dodgeChance);
      expect(higher.kitTier).toBeGreaterThan(lower.kitTier);
    }
  });

  it("maps and clamps the convar value", () => {
    expect(difficultyFromConvar(0).name).toBe("easy");
    expect(difficultyFromConvar(1).name).toBe("medium");
    expect(difficultyFromConvar(3).name).toBe("unfair");
    expect(difficultyFromConvar(-5).name).toBe("easy");
    expect(difficultyFromConvar(99).name).toBe("unfair");
  });

  it("parses the chat command", () => {
    expect(parseDifficultyCommand("-difficulty hard")).toBe("hard");
    expect(parseDifficultyCommand("  -DIFFICULTY Unfair  ")).toBe("unfair");
    expect(parseDifficultyCommand("-difficulty banana")).toBeUndefined();
    expect(parseDifficultyCommand("gg")).toBeUndefined();
  });

  it("smoke profile never retreats, never dodges, never shops", () => {
    expect(E2E_SMOKE_PROFILE.retreatHpPct).toBe(0);
    expect(E2E_SMOKE_PROFILE.dodgeChance).toBe(0);
    expect(E2E_SMOKE_PROFILE.shoppingTier).toBe("none");
    expect(E2E_SMOKE_PROFILE.reactionMs).toBe(0);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/difficulty.test.ts`
Expected: FAIL — cannot resolve `../difficulty`.

- [ ] **Step 3: Write implementation**

Create `src/vscripts/bots/difficulty.ts`:

```ts
/**
 * Single source of truth for bot difficulty (design spec §Difficulty model).
 * One parameter table per tier — every bot behavior knob reads from here.
 * Selected via convar `archer_wars_bot_difficulty` (0-3, registered in
 * GameMode.Activate) or the host's `-difficulty <tier>` chat command
 * (systems/difficultyChat.ts).
 */
export type BotDifficulty = "easy" | "medium" | "hard" | "unfair";

export const DIFFICULTY_ORDER: readonly BotDifficulty[] = ["easy", "medium", "hard", "unfair"];

export interface DifficultyParams {
    name: BotDifficulty;
    /** Gaussian σ, degrees, applied to every aimed cast. */
    aimErrorSigmaDeg: number;
    /** "jitter" = linear intercept with damped velocity (humans juke). */
    leadPrediction: "none" | "linear" | "jitter";
    /** A bot only perceives an arrow this long after launch. */
    reactionMs: number;
    /** Probability a perceived threat triggers a dodge move. */
    dodgeChance: number;
    fadeRule: "never" | "lowHp" | "bigThreat" | "optimal";
    /** 0 basic arrow only, 1 + class ability, 2 full kit, 3 full kit + combos. */
    kitTier: 0 | 1 | 2 | 3;
    shoppingTier: "none" | "basic" | "full";
    locateRule: "never" | "offCooldown" | "noVisibleEnemy" | "hunting";
    /** Retreat when HP fraction drops to this. */
    retreatHpPct: number;
    /** Unfair: threshold shifts up when outnumbered (botAgent.nextState). */
    dynamicRetreat: boolean;
}

export const DIFFICULTY_TIERS: Record<BotDifficulty, DifficultyParams> = {
    easy: {
        name: "easy",
        aimErrorSigmaDeg: 12,
        leadPrediction: "none",
        reactionMs: 600,
        dodgeChance: 0.2,
        fadeRule: "never",
        kitTier: 0,
        shoppingTier: "none",
        locateRule: "never",
        retreatHpPct: 0.15,
        dynamicRetreat: false,
    },
    medium: {
        name: "medium",
        aimErrorSigmaDeg: 7,
        leadPrediction: "linear",
        reactionMs: 400,
        dodgeChance: 0.45,
        fadeRule: "lowHp",
        kitTier: 1,
        shoppingTier: "basic",
        locateRule: "offCooldown",
        retreatHpPct: 0.25,
        dynamicRetreat: false,
    },
    hard: {
        name: "hard",
        aimErrorSigmaDeg: 3,
        leadPrediction: "linear",
        reactionMs: 250,
        dodgeChance: 0.75,
        fadeRule: "bigThreat",
        kitTier: 2,
        shoppingTier: "full",
        locateRule: "noVisibleEnemy",
        retreatHpPct: 0.35,
        dynamicRetreat: false,
    },
    unfair: {
        name: "unfair",
        aimErrorSigmaDeg: 1,
        leadPrediction: "jitter",
        reactionMs: 150,
        dodgeChance: 0.9,
        fadeRule: "optimal",
        kitTier: 3,
        shoppingTier: "full",
        locateRule: "hunting",
        retreatHpPct: 0.35,
        dynamicRetreat: true,
    },
};

/**
 * Deterministic profile for the headless e2e smoke: maximally aggressive
 * (never retreats/shops/dodges) so the spawn→kill→win loop stays fast and
 * bounded, while still exercising real aim + kit-cast code paths.
 */
export const E2E_SMOKE_PROFILE: DifficultyParams = {
    name: "unfair",
    aimErrorSigmaDeg: 1,
    leadPrediction: "linear",
    reactionMs: 0,
    dodgeChance: 0,
    fadeRule: "never",
    kitTier: 1,
    shoppingTier: "none",
    locateRule: "never",
    retreatHpPct: 0,
    dynamicRetreat: false,
};

export function difficultyFromConvar(value: number): DifficultyParams {
    const index = Math.max(0, Math.min(DIFFICULTY_ORDER.length - 1, Math.floor(value)));
    return DIFFICULTY_TIERS[DIFFICULTY_ORDER[index]];
}

/** Parses "-difficulty easy|medium|hard|unfair" (case/whitespace tolerant). */
export function parseDifficultyCommand(text: string): BotDifficulty | undefined {
    const match = text.trim().toLowerCase().match(/^-difficulty\s+(\w+)$/);
    if (!match) return undefined;
    const tier = match[1] as BotDifficulty;
    return DIFFICULTY_ORDER.includes(tier) ? tier : undefined;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/difficulty.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/bots/difficulty.ts src/vscripts/bots/__tests__/difficulty.test.ts
git commit -m "feat(bots): difficulty tier tables, convar mapping, -difficulty chat parse"
```

---

### Task 3: `persona.ts` — per-bot humanizer seed

**Files:**
- Create: `src/vscripts/bots/persona.ts`
- Test: `src/vscripts/bots/__tests__/persona.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `interface BotPersona { aggression: number; rangeOffset: number; thinkJitter: number; orbitDir: 1 | -1 }`
  - `mulberry32(seed: number): () => number` — deterministic uniform [0,1) RNG (also injected into agents for testability)
  - `personaFor(playerId: number): BotPersona` — deterministic per player id

- [ ] **Step 1: Write the failing test**

Create `src/vscripts/bots/__tests__/persona.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { mulberry32, personaFor } from "../persona";

describe("persona", () => {
  it("mulberry32 is deterministic and in [0,1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("same playerId gives same persona", () => {
    expect(personaFor(3)).toEqual(personaFor(3));
  });

  it("different playerIds give different personas", () => {
    const a = personaFor(3);
    const b = personaFor(7);
    expect(a.aggression !== b.aggression || a.rangeOffset !== b.rangeOffset || a.thinkJitter !== b.thinkJitter).toBe(true);
  });

  it("fields stay in spec ranges", () => {
    for (let id = 0; id < 24; id++) {
      const p = personaFor(id);
      expect(p.aggression).toBeGreaterThanOrEqual(0.9);
      expect(p.aggression).toBeLessThanOrEqual(1.1);
      expect(p.rangeOffset).toBeGreaterThanOrEqual(-100);
      expect(p.rangeOffset).toBeLessThanOrEqual(100);
      expect(p.thinkJitter).toBeGreaterThanOrEqual(0.85);
      expect(p.thinkJitter).toBeLessThanOrEqual(1.15);
      expect([1, -1]).toContain(p.orbitDir);
    }
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/persona.test.ts`
Expected: FAIL — cannot resolve `../persona`.

- [ ] **Step 3: Write implementation**

Create `src/vscripts/bots/persona.ts`:

```ts
/**
 * Per-bot humanizer (design spec §Humanizer): nine bots must not move in
 * lockstep. Each fake client gets a deterministic persona seeded from its
 * PlayerID — aggression ±10%, preferred-range offset ±100, think-interval
 * jitter ±15%, and a fixed orbit direction.
 */
export interface BotPersona {
    /** 0.9–1.1; >1 fights closer than the kit's preferred band. */
    aggression: number;
    /** -100..100 units added to the preferred engagement band. */
    rangeOffset: number;
    /** 0.85–1.15 multiplier on the think interval. */
    thinkJitter: number;
    orbitDir: 1 | -1;
}

/** Small deterministic PRNG (mulberry32) — pure, seedable, test-friendly. */
export function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function personaFor(playerId: number): BotPersona {
    // Offset the seed so playerId 0 doesn't degenerate to seed 0.
    const rng = mulberry32(playerId * 2654435761 + 1);
    return {
        aggression: 0.9 + rng() * 0.2,
        rangeOffset: (rng() * 2 - 1) * 100,
        thinkJitter: 0.85 + rng() * 0.3,
        orbitDir: rng() < 0.5 ? 1 : -1,
    };
}
```

**tstl note:** `Math.imul` is supported by tstl's Math polyfill. If `bun run build:vscripts` (Task 10) complains, replace each `Math.imul(a, b)` with `(a * b) >>> 0` — precision is acceptable for a persona seed.

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/persona.test.ts`
Expected: PASS (4 tests).

- [ ] **Step 5: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/bots/persona.ts src/vscripts/bots/__tests__/persona.test.ts
git commit -m "feat(bots): deterministic per-bot persona (humanizer seeds)"
```

---

### Task 4: `arrowTracker.ts` — threat records + registry

**Files:**
- Create: `src/vscripts/bots/arrowTracker.ts`
- Test: `src/vscripts/bots/__tests__/arrowTracker.test.ts`

**Interfaces:**
- Consumes: `Vec2`, `add`, `scale` from Task 1.
- Produces:
  - `interface ArrowThreatRecord { kind: "arrow"; abilityName: string; casterPlayerId: number; origin: Vec2; dir: Vec2; speed: number; distance: number; radius: number; firedAt: number }`
  - `interface ZoneThreatRecord { kind: "zone"; abilityName: string; casterPlayerId: number; center: Vec2; radius: number; impactAt: number; firedAt: number }`
  - `type ThreatRecord = ArrowThreatRecord | ZoneThreatRecord`
  - `const MAX_TRACKED_THREATS = 128`
  - `arrowPositionAt(a: ArrowThreatRecord, now: number): Vec2`
  - `threatExpired(t: ThreatRecord, now: number): boolean`
  - `class ThreatRegistry { track(t: ThreatRecord): void; live(now: number): ThreatRecord[] }`

Times are in **seconds** (`GameRules.GetGameTime()` domain).

- [ ] **Step 1: Write the failing test**

Create `src/vscripts/bots/__tests__/arrowTracker.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import {
  ArrowThreatRecord,
  MAX_TRACKED_THREATS,
  ThreatRegistry,
  ZoneThreatRecord,
  arrowPositionAt,
  threatExpired,
} from "../arrowTracker";

function arrow(overrides: Partial<ArrowThreatRecord> = {}): ArrowThreatRecord {
  return {
    kind: "arrow",
    abilityName: "archer_arrow",
    casterPlayerId: 1,
    origin: { x: 0, y: 0 },
    dir: { x: 1, y: 0 },
    speed: 1800,
    distance: 1500,
    radius: 70,
    firedAt: 0,
    ...overrides,
  };
}

describe("arrowTracker", () => {
  it("computes in-flight position", () => {
    const p = arrowPositionAt(arrow(), 0.5);
    expect(p.x).toBeCloseTo(900);
    expect(p.y).toBeCloseTo(0);
  });

  it("expires arrows past max travel distance", () => {
    expect(threatExpired(arrow(), 0.5)).toBe(false); // 900 < 1500
    expect(threatExpired(arrow(), 1.0)).toBe(true); // 1800 > 1500
  });

  it("expires zones after impact", () => {
    const zone: ZoneThreatRecord = {
      kind: "zone",
      abilityName: "archer_holy_arrow",
      casterPlayerId: 2,
      center: { x: 100, y: 100 },
      radius: 300,
      impactAt: 2.0,
      firedAt: 0,
    };
    expect(threatExpired(zone, 1.9)).toBe(false);
    expect(threatExpired(zone, 2.1)).toBe(true);
  });

  it("live() prunes expired records", () => {
    const registry = new ThreatRegistry();
    registry.track(arrow({ firedAt: 0 }));
    registry.track(arrow({ firedAt: 5 }));
    const live = registry.live(5.1);
    expect(live.length).toBe(1);
    expect(live[0].firedAt).toBe(5);
  });

  it("caps the registry, dropping oldest", () => {
    const registry = new ThreatRegistry();
    for (let i = 0; i < MAX_TRACKED_THREATS + 10; i++) {
      registry.track(arrow({ firedAt: 1000 + i })); // far future = never expires yet
    }
    const live = registry.live(0);
    expect(live.length).toBe(MAX_TRACKED_THREATS);
    expect(live[0].firedAt).toBe(1010); // first 10 dropped
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/arrowTracker.test.ts`
Expected: FAIL — cannot resolve `../arrowTracker`.

Note on the expiry test at `now: 0` with `firedAt: 1000`: elapsed is negative, traveled distance negative, not expired — intended (records from "the future" only occur in tests).

- [ ] **Step 3: Write implementation**

Create `src/vscripts/bots/arrowTracker.ts`:

```ts
import { Vec2, add, scale } from "./vec";

/**
 * Registry of live projectile/zone threats bots can perceive and dodge.
 *
 * The engine exposes NO API to enumerate in-flight projectiles from Lua —
 * but every damaging arrow in this game is fired by our own ability code
 * (`CreateLinearProjectile` in archer_arrow / spread / sniper / explosive)
 * and Holy Arrow is our own delayed ground AoE. Each launch site registers
 * its shot here (see bots/threatRegistrySingleton.ts + the ability hooks),
 * making this registry the bots' only — and complete — projectile sense.
 *
 * Difficulty gates what a bot actually reacts to: `dodge.perceivedThreats`
 * filters by reaction delay and ownership; this module just does bookkeeping
 * and kinematics. Times are seconds (GameRules.GetGameTime domain).
 */
export interface ArrowThreatRecord {
    kind: "arrow";
    abilityName: string;
    casterPlayerId: number;
    origin: Vec2;
    dir: Vec2;
    speed: number;
    /** Max travel distance; the arrow expires after distance/speed seconds. */
    distance: number;
    radius: number;
    firedAt: number;
}

export interface ZoneThreatRecord {
    kind: "zone";
    abilityName: string;
    casterPlayerId: number;
    center: Vec2;
    radius: number;
    /** When the delayed AoE lands; the zone is harmless (expired) after. */
    impactAt: number;
    firedAt: number;
}

export type ThreatRecord = ArrowThreatRecord | ZoneThreatRecord;

export const MAX_TRACKED_THREATS = 128;

export function arrowPositionAt(a: ArrowThreatRecord, now: number): Vec2 {
    return add(a.origin, scale(a.dir, a.speed * (now - a.firedAt)));
}

export function threatExpired(t: ThreatRecord, now: number): boolean {
    if (t.kind === "arrow") return t.speed * (now - t.firedAt) > t.distance;
    return now > t.impactAt;
}

export class ThreatRegistry {
    private threats: ThreatRecord[] = [];

    track(t: ThreatRecord): void {
        this.threats.push(t);
        while (this.threats.length > MAX_TRACKED_THREATS) this.threats.shift();
    }

    /** Live (non-expired) records; prunes as a side effect so memory stays bounded. */
    live(now: number): ThreatRecord[] {
        this.threats = this.threats.filter(t => !threatExpired(t, now));
        return this.threats;
    }
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/arrowTracker.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/bots/arrowTracker.ts src/vscripts/bots/__tests__/arrowTracker.test.ts
git commit -m "feat(bots): threat registry — arrow/zone records with kinematics + expiry"
```

---

### Task 5: `aim.ts` — intercept prediction + gaussian aim error

**Files:**
- Create: `src/vscripts/bots/aim.ts`
- Test: `src/vscripts/bots/__tests__/aim.test.ts`

**Interfaces:**
- Consumes: `Vec2`, `add`, `sub`, `scale`, `dot`, `dist`, `rotate` (Task 1).
- Produces:
  - `interceptPoint(shooter: Vec2, targetPos: Vec2, targetVel: Vec2, projectileSpeed: number): Vec2`
  - `gaussian(rng: () => number): number` — standard normal via Box-Muller
  - `applyAimError(shooter: Vec2, aimPoint: Vec2, sigmaDeg: number, rng: () => number): Vec2` — rotates the aim ray around the shooter by `gaussian(rng) * sigmaDeg` degrees

- [ ] **Step 1: Write the failing test**

Create `src/vscripts/bots/__tests__/aim.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { applyAimError, gaussian, interceptPoint } from "../aim";
import { dist, vec } from "../vec";

describe("interceptPoint", () => {
  it("aims straight at a stationary target", () => {
    const p = interceptPoint(vec(0, 0), vec(1000, 0), vec(0, 0), 1800);
    expect(p.x).toBeCloseTo(1000);
    expect(p.y).toBeCloseTo(0);
  });

  it("leads a crossing target so arrival times match", () => {
    const shooter = vec(0, 0);
    const p = interceptPoint(shooter, vec(1000, 0), vec(0, 300), 1800);
    expect(p.y).toBeGreaterThan(0);
    // Projectile flight time to intercept == target travel time to intercept.
    const projectileTime = dist(shooter, p) / 1800;
    const targetTime = p.y / 300;
    expect(projectileTime).toBeCloseTo(targetTime, 3);
  });

  it("falls back to current position when no intercept exists", () => {
    // Target outruns the projectile directly away.
    const p = interceptPoint(vec(0, 0), vec(1000, 0), vec(2000, 0), 1800);
    expect(p).toEqual({ x: 1000, y: 0 });
  });
});

describe("gaussian", () => {
  it("returns ~0 for median inputs", () => {
    const rng = seq([0.5, 0.25]);
    expect(Math.abs(gaussian(rng))).toBeLessThan(1e-10);
  });

  it("is deterministic given the same rng", () => {
    expect(gaussian(seq([0.1, 0.7]))).toBe(gaussian(seq([0.1, 0.7])));
  });
});

describe("applyAimError", () => {
  it("sigma 0 leaves the aim unchanged", () => {
    const p = applyAimError(vec(0, 0), vec(1000, 0), 0, seq([0.1, 0.7]));
    expect(p.x).toBeCloseTo(1000);
    expect(p.y).toBeCloseTo(0);
  });

  it("rotates around the shooter, preserving range", () => {
    const shooter = vec(100, 100);
    const aim = vec(1100, 100);
    const p = applyAimError(shooter, aim, 10, seq([0.1, 0]));
    expect(dist(shooter, p)).toBeCloseTo(dist(shooter, aim), 6);
    expect(p.y).not.toBeCloseTo(100, 1); // actually rotated
  });
});

function seq(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/aim.test.ts`
Expected: FAIL — cannot resolve `../aim`.

- [ ] **Step 3: Write implementation**

Create `src/vscripts/bots/aim.ts`:

```ts
import { Vec2, add, dot, rotate, scale, sub } from "./vec";

/**
 * Shot-leading and aim-error model (design spec §Difficulty model).
 * Pure math — the caller supplies positions, velocity, projectile speed,
 * difficulty sigma, and an rng; gets back a world position to cast at.
 */

/**
 * First-order intercept: where to aim so a projectile at `projectileSpeed`
 * meets a target moving at constant `targetVel`. Solves
 * |rel + v·t| = s·t  →  (v·v - s²)t² + 2(rel·v)t + rel·rel = 0
 * for the smallest positive t. Falls back to the target's current position
 * when no positive solution exists (target outruns the projectile) or the
 * solution is absurdly far out (> 3 s).
 */
export function interceptPoint(shooter: Vec2, targetPos: Vec2, targetVel: Vec2, projectileSpeed: number): Vec2 {
    const rel = sub(targetPos, shooter);
    const a = dot(targetVel, targetVel) - projectileSpeed * projectileSpeed;
    const b = 2 * dot(rel, targetVel);
    const c = dot(rel, rel);

    let t: number | undefined;
    if (Math.abs(a) < 1e-6) {
        if (Math.abs(b) > 1e-6) t = -c / b;
    } else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) {
            const sq = Math.sqrt(disc);
            const t1 = (-b - sq) / (2 * a);
            const t2 = (-b + sq) / (2 * a);
            if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
            else if (t1 > 0) t = t1;
            else if (t2 > 0) t = t2;
        }
    }

    if (t === undefined || t <= 0 || t > 3) return targetPos;
    return add(targetPos, scale(targetVel, t));
}

/** Standard normal via Box-Muller. Consumes exactly two rng values. */
export function gaussian(rng: () => number): number {
    const u1 = Math.max(rng(), 1e-12); // guard log(0)
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Rotates the shooter→aim ray by a gaussian angle with the tier's sigma.
 * Angular (not positional) error: misses grow with range, like a human's.
 */
export function applyAimError(shooter: Vec2, aimPoint: Vec2, sigmaDeg: number, rng: () => number): Vec2 {
    if (sigmaDeg === 0) return aimPoint;
    const angle = (gaussian(rng) * sigmaDeg * Math.PI) / 180;
    return add(shooter, rotate(sub(aimPoint, shooter), angle));
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/aim.test.ts`
Expected: PASS (7 tests).

- [ ] **Step 5: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/bots/aim.ts src/vscripts/bots/__tests__/aim.test.ts
git commit -m "feat(bots): intercept lead prediction + gaussian angular aim error"
```

---

### Task 6: `dodge.ts` — threat assessment + escape geometry

**Files:**
- Create: `src/vscripts/bots/dodge.ts`
- Test: `src/vscripts/bots/__tests__/dodge.test.ts`

**Interfaces:**
- Consumes: `ThreatRecord`, `ArrowThreatRecord`, `arrowPositionAt`, `threatExpired` (Task 4); vec ops (Task 1).
- Produces:
  - `interface DodgeAssessment { record: ThreatRecord; timeToImpact: number; escape: Vec2 }`
  - `perceivedThreats(threats: ThreatRecord[], selfPlayerId: number, now: number, reactionMs: number): ThreatRecord[]`
  - `assessThreat(t: ThreatRecord, selfPos: Vec2, now: number): DodgeAssessment | undefined`
  - `mostUrgent(assessments: DodgeAssessment[]): DodgeAssessment | undefined`
  - Constants: `SELF_RADIUS = 50`, `THREAT_HORIZON_SECONDS = 1.5`, `DODGE_STEP = 250`

- [ ] **Step 1: Write the failing test**

Create `src/vscripts/bots/__tests__/dodge.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { ArrowThreatRecord, ZoneThreatRecord } from "../arrowTracker";
import { assessThreat, mostUrgent, perceivedThreats } from "../dodge";
import { dist, vec } from "../vec";

function arrow(overrides: Partial<ArrowThreatRecord> = {}): ArrowThreatRecord {
  return {
    kind: "arrow",
    abilityName: "archer_arrow",
    casterPlayerId: 1,
    origin: { x: 0, y: 0 },
    dir: { x: 1, y: 0 },
    speed: 1800,
    distance: 1500,
    radius: 70,
    firedAt: 0,
    ...overrides,
  };
}

const zone: ZoneThreatRecord = {
  kind: "zone",
  abilityName: "archer_holy_arrow",
  casterPlayerId: 1,
  center: { x: 0, y: 0 },
  radius: 300,
  impactAt: 1.0,
  firedAt: 0,
};

describe("assessThreat — arrows", () => {
  it("flags a head-on arrow and escapes perpendicular", () => {
    const self = vec(500, 30);
    const a = assessThreat(arrow(), self, 0.1);
    expect(a).toBeDefined();
    expect(a!.timeToImpact).toBeCloseTo(320 / 1800, 3);
    expect(a!.escape.y).toBeGreaterThan(self.y); // dodges away from the path
    expect(a!.escape.x).toBeCloseTo(self.x);
  });

  it("ignores an arrow passing wide", () => {
    expect(assessThreat(arrow(), vec(500, 200), 0.1)).toBeUndefined();
  });

  it("ignores an arrow already past", () => {
    expect(assessThreat(arrow(), vec(100, 0), 0.1)).toBeUndefined();
  });

  it("ignores an arrow that lands short", () => {
    expect(assessThreat(arrow({ distance: 200 }), vec(1000, 0), 0.05)).toBeUndefined();
  });
});

describe("assessThreat — zones", () => {
  it("escapes a zone it is standing in", () => {
    const a = assessThreat(zone, vec(100, 0), 0.5);
    expect(a).toBeDefined();
    expect(a!.timeToImpact).toBeCloseTo(0.5);
    expect(dist(a!.escape, zone.center)).toBeGreaterThan(zone.radius);
  });

  it("ignores a zone it is outside of", () => {
    expect(assessThreat(zone, vec(500, 0), 0.5)).toBeUndefined();
  });
});

describe("perceivedThreats", () => {
  it("filters own arrows and applies reaction delay", () => {
    const threats = [
      arrow({ casterPlayerId: 5 }), // own arrow
      arrow({ casterPlayerId: 1, firedAt: 0.0 }), // old enough to perceive
      arrow({ casterPlayerId: 2, firedAt: 0.4 }), // too fresh at now=0.5, reaction 400ms
    ];
    const seen = perceivedThreats(threats, 5, 0.5, 400);
    expect(seen.length).toBe(1);
    expect(seen[0].casterPlayerId).toBe(1);
  });
});

describe("mostUrgent", () => {
  it("returns the smallest time-to-impact", () => {
    const near = assessThreat(arrow(), vec(300, 0), 0.1)!;
    const far = assessThreat(arrow(), vec(1200, 0), 0.1)!;
    expect(mostUrgent([far, near])).toBe(near);
    expect(mostUrgent([])).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/dodge.test.ts`
Expected: FAIL — cannot resolve `../dodge`.

- [ ] **Step 3: Write implementation**

Create `src/vscripts/bots/dodge.ts`:

```ts
import { ThreatRecord, arrowPositionAt, threatExpired } from "./arrowTracker";
import { Vec2, add, cross, dist, dot, normalize, perp, scale, sub } from "./vec";

/**
 * Reflex-layer geometry (design spec §Reflex layer): given the threat
 * registry and the bot's position, decide what is about to hit and where to
 * step. Difficulty enters twice — `perceivedThreats` applies the tier's
 * reaction delay, and the CALLER rolls the tier's dodge chance before acting
 * on an assessment.
 */
export const SELF_RADIUS = 50;
export const THREAT_HORIZON_SECONDS = 1.5;
export const DODGE_STEP = 250;

export interface DodgeAssessment {
    record: ThreatRecord;
    timeToImpact: number;
    escape: Vec2;
}

/** Threats this bot can react to: not its own, not expired, and only reactionMs after launch. */
export function perceivedThreats(
    threats: ThreatRecord[],
    selfPlayerId: number,
    now: number,
    reactionMs: number,
): ThreatRecord[] {
    return threats.filter(
        t => t.casterPlayerId !== selfPlayerId && !threatExpired(t, now) && now - t.firedAt >= reactionMs / 1000,
    );
}

export function assessThreat(t: ThreatRecord, selfPos: Vec2, now: number): DodgeAssessment | undefined {
    if (t.kind === "zone") {
        if (now >= t.impactAt) return undefined;
        if (dist(selfPos, t.center) >= t.radius + SELF_RADIUS) return undefined;
        const timeToImpact = t.impactAt - now;
        if (timeToImpact > THREAT_HORIZON_SECONDS) return undefined;
        // Walk straight out of the circle, with margin.
        const away = normalize(sub(selfPos, t.center));
        return { record: t, timeToImpact, escape: add(t.center, scale(away, t.radius + SELF_RADIUS + 100)) };
    }

    const pos = arrowPositionAt(t, now);
    const toSelf = sub(selfPos, pos);
    const along = dot(toSelf, t.dir);
    if (along <= 0) return undefined; // already past us
    const remaining = t.distance - t.speed * (now - t.firedAt);
    if (along > remaining) return undefined; // lands short
    const side = cross(t.dir, toSelf) >= 0 ? 1 : (-1 as 1 | -1);
    const perpDist = Math.abs(cross(t.dir, toSelf));
    if (perpDist >= t.radius + SELF_RADIUS) return undefined; // passes wide
    const timeToImpact = along / t.speed;
    if (timeToImpact > THREAT_HORIZON_SECONDS) return undefined;
    // Step perpendicular to the arrow path, on the side we're already on.
    return { record: t, timeToImpact, escape: add(selfPos, scale(perp(t.dir, side as 1 | -1), DODGE_STEP)) };
}

export function mostUrgent(assessments: DodgeAssessment[]): DodgeAssessment | undefined {
    let best: DodgeAssessment | undefined;
    for (const a of assessments) {
        if (!best || a.timeToImpact < best.timeToImpact) best = a;
    }
    return best;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/dodge.test.ts`
Expected: PASS (8 tests).

- [ ] **Step 5: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/bots/dodge.ts src/vscripts/bots/__tests__/dodge.test.ts
git commit -m "feat(bots): dodge geometry — threat assessment, reaction gating, escape picks"
```

---

### Task 7: `targetSelect.ts` — target scoring

**Files:**
- Create: `src/vscripts/bots/targetSelect.ts`
- Test: `src/vscripts/bots/__tests__/targetSelect.test.ts`

**Interfaces:**
- Consumes: `Vec2`, `dist` (Task 1).
- Produces:
  - `interface TargetCandidate { id: number; pos: Vec2; hpPct: number }`
  - `selectTarget(selfPos: Vec2, candidates: TargetCandidate[], currentTargetId?: number): number | undefined`

Scoring (fixed weights): `-dist/1000` + `(1 - hpPct) * 1.2` + `0.8 if hpPct <= 0.25` (finisher) + `0.4 if id === currentTargetId` (stickiness).

- [ ] **Step 1: Write the failing test**

Create `src/vscripts/bots/__tests__/targetSelect.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { selectTarget } from "../targetSelect";
import { vec } from "../vec";

const self = vec(0, 0);

describe("selectTarget", () => {
  it("returns undefined with no candidates", () => {
    expect(selectTarget(self, [])).toBeUndefined();
  });

  it("prefers the closer of two equal-HP targets", () => {
    const id = selectTarget(self, [
      { id: 1, pos: vec(500, 0), hpPct: 1.0 },
      { id: 2, pos: vec(1500, 0), hpPct: 1.0 },
    ]);
    expect(id).toBe(1);
  });

  it("prefers the lower-HP of two equidistant targets", () => {
    const id = selectTarget(self, [
      { id: 1, pos: vec(800, 0), hpPct: 0.9 },
      { id: 2, pos: vec(0, 800), hpPct: 0.3 },
    ]);
    expect(id).toBe(2);
  });

  it("chases a finishable target over a closer healthy one", () => {
    const id = selectTarget(self, [
      { id: 1, pos: vec(400, 0), hpPct: 1.0 },
      { id: 2, pos: vec(900, 0), hpPct: 0.2 },
    ]);
    expect(id).toBe(2);
  });

  it("sticks with the current target despite a slightly better option", () => {
    const candidates = [
      { id: 1, pos: vec(600, 0), hpPct: 1.0 },
      { id: 2, pos: vec(900, 0), hpPct: 1.0 },
    ];
    expect(selectTarget(self, candidates, 2)).toBe(2); // sticky
    expect(selectTarget(self, candidates)).toBe(1); // no stickiness → closest
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/targetSelect.test.ts`
Expected: FAIL — cannot resolve `../targetSelect`.

- [ ] **Step 3: Write implementation**

Create `src/vscripts/bots/targetSelect.ts`:

```ts
import { Vec2, dist } from "./vec";

/**
 * ENGAGE-state target scoring (design spec §FSM states): closer is better,
 * lower HP is better, a finishable target is worth a detour, and the current
 * target gets a stickiness bonus so bots don't flip-flop mid-fight the way
 * no human would.
 */
export interface TargetCandidate {
    id: number;
    pos: Vec2;
    hpPct: number;
}

const DISTANCE_WEIGHT = 1 / 1000; // -1 score per 1000 units
const LOW_HP_WEIGHT = 1.2;
const FINISHER_BONUS = 0.8;
const FINISHER_HP_PCT = 0.25;
const STICKINESS_BONUS = 0.4;

export function selectTarget(
    selfPos: Vec2,
    candidates: TargetCandidate[],
    currentTargetId?: number,
): number | undefined {
    let bestId: number | undefined;
    let bestScore = -Infinity;
    for (const c of candidates) {
        let score = -dist(selfPos, c.pos) * DISTANCE_WEIGHT + (1 - c.hpPct) * LOW_HP_WEIGHT;
        if (c.hpPct <= FINISHER_HP_PCT) score += FINISHER_BONUS;
        if (c.id === currentTargetId) score += STICKINESS_BONUS;
        if (score > bestScore) {
            bestScore = score;
            bestId = c.id;
        }
    }
    return bestId;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/targetSelect.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/bots/targetSelect.ts src/vscripts/bots/__tests__/targetSelect.test.ts
git commit -m "feat(bots): target scoring — distance, low-HP, finisher, stickiness"
```

---

### Task 8: `shopBrain.ts` — build orders + purchase decisions

**Files:**
- Create: `src/vscripts/bots/shopBrain.ts`
- Test: `src/vscripts/bots/__tests__/shopBrain.test.ts`

**Interfaces:**
- Consumes: `SHOP_ITEMS`, `findShopItem` from `src/vscripts/lib/itemCatalog.ts` (pure, already vitest-safe).
- Produces:
  - `type ShoppingTier = "none" | "basic" | "full"`
  - `const BASIC_BUILD_ORDER: readonly string[]`, `const FULL_BUILD_ORDER: readonly string[]`
  - `interface PlannedPurchase { itemName: string; cost: number }`
  - `nextPurchase(owned: readonly string[], tier: ShoppingTier): PlannedPurchase | undefined`
  - `shouldShop(gold: number, next: PlannedPurchase | undefined): boolean`

- [ ] **Step 1: Write the failing test**

Create `src/vscripts/bots/__tests__/shopBrain.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { findShopItem } from "../../lib/itemCatalog";
import { BASIC_BUILD_ORDER, FULL_BUILD_ORDER, nextPurchase, shouldShop } from "../shopBrain";

describe("build orders", () => {
  it("every build-order entry exists in the shop catalog", () => {
    for (const name of FULL_BUILD_ORDER) {
      expect(findShopItem(name), name).toBeDefined();
    }
  });

  it("full build extends the basic build", () => {
    expect(FULL_BUILD_ORDER.slice(0, BASIC_BUILD_ORDER.length)).toEqual([...BASIC_BUILD_ORDER]);
  });
});

describe("nextPurchase", () => {
  it("tier none never shops", () => {
    expect(nextPurchase([], "none")).toBeUndefined();
  });

  it("walks the basic build in order", () => {
    expect(nextPurchase([], "basic")).toEqual({ itemName: "item_welling_boots", cost: 600 });
    expect(nextPurchase(["item_welling_boots"], "basic")).toEqual({ itemName: "item_reinforced_bow", cost: 750 });
    expect(nextPurchase(["item_welling_boots", "item_reinforced_bow"], "basic")).toBeUndefined();
  });

  it("tier full continues past the basic build", () => {
    const next = nextPurchase(["item_welling_boots", "item_reinforced_bow"], "full");
    expect(next).toBeDefined();
    expect(BASIC_BUILD_ORDER).not.toContain(next!.itemName);
  });
});

describe("shouldShop", () => {
  it("requires an affordable next item", () => {
    const next = { itemName: "item_welling_boots", cost: 600 };
    expect(shouldShop(599, next)).toBe(false);
    expect(shouldShop(600, next)).toBe(true);
    expect(shouldShop(9999, undefined)).toBe(false);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/shopBrain.test.ts`
Expected: FAIL — cannot resolve `../shopBrain`.

- [ ] **Step 3: Write implementation**

Create `src/vscripts/bots/shopBrain.ts`:

```ts
import { findShopItem } from "../lib/itemCatalog";

/**
 * Bot shopping decisions (design spec §FSM states / SHOP). Build orders are
 * deliberately class-agnostic in v1 — boots + arrow damage benefit every
 * archer. Costs come from lib/itemCatalog (the same source the human shop
 * panel uses), and the actual purchase goes through the same
 * shop-zone/gold checks humans face (botAgent.shop mirrors
 * systems/shopPurchase.ts).
 */
export type ShoppingTier = "none" | "basic" | "full";

export const BASIC_BUILD_ORDER: readonly string[] = ["item_welling_boots", "item_reinforced_bow"];

export const FULL_BUILD_ORDER: readonly string[] = [
    ...BASIC_BUILD_ORDER,
    "item_lifesteal_mask",
    "item_marksmans_luck",
    "item_dual_arrows",
    "item_phoenix_shortbow",
];

export interface PlannedPurchase {
    itemName: string;
    cost: number;
}

/** First unowned item in the tier's build order (bots save up; no skipping ahead). */
export function nextPurchase(owned: readonly string[], tier: ShoppingTier): PlannedPurchase | undefined {
    if (tier === "none") return undefined;
    const order = tier === "basic" ? BASIC_BUILD_ORDER : FULL_BUILD_ORDER;
    for (const itemName of order) {
        if (owned.includes(itemName)) continue;
        const item = findShopItem(itemName);
        if (!item) return undefined; // catalog drift — fail closed, covered by tests
        return { itemName, cost: item.cost };
    }
    return undefined;
}

export function shouldShop(gold: number, next: PlannedPurchase | undefined): boolean {
    return next !== undefined && gold >= next.cost;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/shopBrain.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/bots/shopBrain.ts src/vscripts/bots/__tests__/shopBrain.test.ts
git commit -m "feat(bots): shop brain — tiered build orders + purchase gating"
```

---

### Task 9: kit advisors (pure) + `explosiveCharges.peek`

**Files:**
- Modify: `src/vscripts/lib/explosiveCharges.ts` (add `peek`)
- Modify: `src/vscripts/lib/__tests__/explosiveCharges.test.ts` (add one test)
- Create: `src/vscripts/bots/kits/kitAdvisor.ts`
- Create: `src/vscripts/bots/kits/assault.ts`
- Create: `src/vscripts/bots/kits/sniper.ts`
- Create: `src/vscripts/bots/kits/shadow.ts`
- Create: `src/vscripts/bots/kits/demolitionist.ts`
- Test: `src/vscripts/bots/__tests__/kits.test.ts`

**Interfaces:**
- Consumes: `Vec2` (Task 1).
- Produces:
  - `interface KitTarget { pos: Vec2; hpPct: number; distance: number; stationary: boolean }`
  - `interface KitContext { selfHpPct: number; target?: KitTarget; clusterCount: number; plantedCharges: number; kitTier: 0 | 1 | 2 | 3 }`
  - `interface AbilityState { name: string; castable: boolean }`
  - `interface CastPlan { abilityName: string; targetPos?: Vec2 }` (no `targetPos` = no-target cast)
  - `adviseKit(heroUnitName: string, ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined`
  - On `ExplosiveChargeRegistry`: `peek(casterId: number): readonly ChargeLocation[]` (read without draining)

Rules (from spec §Kit advisors): shared Holy Arrow first (kitTier ≥ 1, target hpPct ≤ 0.35, distance ≤ 1800); then class ability (kitTier ≥ 1): Assault spread at ≤ 900 or cluster ≥ 2; Sniper shot on stationary target or distance ≥ 1400; Shadow hook in the 600–1100 band; Demolitionist detonates at kitTier ≥ 2 with ≥ 2 planted charges near the target, otherwise seeds explosive arrows.

- [ ] **Step 1: Add `peek` to ExplosiveChargeRegistry — failing test first**

Append to `src/vscripts/lib/__tests__/explosiveCharges.test.ts` inside the existing `describe`:

```ts
  it("peek reads without draining", () => {
    const registry = new ExplosiveChargeRegistry();
    registry.plant(1, { x: 10, y: 20, z: 0 });
    registry.plant(1, { x: 30, y: 40, z: 0 });
    expect(registry.peek(1).length).toBe(2);
    expect(registry.peek(1).length).toBe(2); // still there
    expect(registry.peek(9)).toEqual([]);
  });
```

Run: `bunx vitest run src/vscripts/lib/__tests__/explosiveCharges.test.ts` — expect FAIL (`peek is not a function`).

Then add to `src/vscripts/lib/explosiveCharges.ts`, inside the class after `count`:

```ts
    /** Reads planted charges without draining — bot kit advisors use this to time Detonate. */
    peek(casterId: number): readonly ChargeLocation[] {
        return this.charges.get(casterId) ?? [];
    }
```

Run again — expect PASS.

- [ ] **Step 2: Write the failing kit tests**

Create `src/vscripts/bots/__tests__/kits.test.ts`:

```ts
import { describe, expect, it } from "vitest";
import { AbilityState, KitContext, adviseKit } from "../kits/kitAdvisor";

const ASSAULT = "npc_dota_hero_windrunner_custom";
const SNIPER = "npc_dota_hero_mirana_custom";
const SHADOW = "npc_dota_hero_drow_ranger_custom";
const DEMO = "npc_dota_hero_clinkz_custom";

function allCastable(...names: string[]): AbilityState[] {
  return names.map(name => ({ name, castable: true }));
}

function ctx(overrides: Partial<KitContext> = {}): KitContext {
  return {
    selfHpPct: 1.0,
    target: { pos: { x: 800, y: 0 }, hpPct: 0.8, distance: 800, stationary: false },
    clusterCount: 1,
    plantedCharges: 0,
    kitTier: 2,
    ...overrides,
  };
}

describe("shared rules", () => {
  it("kitTier 0 never casts anything", () => {
    expect(adviseKit(ASSAULT, ctx({ kitTier: 0 }), allCastable("archer_spread_shot", "archer_holy_arrow"))).toBeUndefined();
  });

  it("holy arrow takes precedence on a low-HP target", () => {
    const plan = adviseKit(ASSAULT, ctx({ target: { pos: { x: 800, y: 0 }, hpPct: 0.3, distance: 800, stationary: false } }), allCastable("archer_spread_shot", "archer_holy_arrow"));
    expect(plan?.abilityName).toBe("archer_holy_arrow");
    expect(plan?.targetPos).toEqual({ x: 800, y: 0 });
  });

  it("holy arrow is skipped when not castable (Shadow has no slot)", () => {
    const plan = adviseKit(SHADOW, ctx({ target: { pos: { x: 800, y: 0 }, hpPct: 0.3, distance: 800, stationary: false } }), [
      { name: "archer_hook", castable: true },
      { name: "archer_holy_arrow", castable: false },
    ]);
    expect(plan?.abilityName).toBe("archer_hook");
  });
});

describe("assault", () => {
  it("spreads at close range", () => {
    expect(adviseKit(ASSAULT, ctx(), allCastable("archer_spread_shot"))?.abilityName).toBe("archer_spread_shot");
  });

  it("spreads into a cluster even at long range", () => {
    const c = ctx({ clusterCount: 2, target: { pos: { x: 1200, y: 0 }, hpPct: 0.8, distance: 1200, stationary: false } });
    expect(adviseKit(ASSAULT, c, allCastable("archer_spread_shot"))?.abilityName).toBe("archer_spread_shot");
  });

  it("holds spread at long range on a lone target", () => {
    const c = ctx({ target: { pos: { x: 1200, y: 0 }, hpPct: 0.8, distance: 1200, stationary: false } });
    expect(adviseKit(ASSAULT, c, allCastable("archer_spread_shot"))).toBeUndefined();
  });
});

describe("sniper", () => {
  it("snipes a stationary target", () => {
    const c = ctx({ target: { pos: { x: 800, y: 0 }, hpPct: 0.8, distance: 800, stationary: true } });
    expect(adviseKit(SNIPER, c, allCastable("archer_sniper_shot"))?.abilityName).toBe("archer_sniper_shot");
  });

  it("snipes at extreme range even if moving", () => {
    const c = ctx({ target: { pos: { x: 1500, y: 0 }, hpPct: 0.8, distance: 1500, stationary: false } });
    expect(adviseKit(SNIPER, c, allCastable("archer_sniper_shot"))?.abilityName).toBe("archer_sniper_shot");
  });

  it("holds on a close moving target", () => {
    expect(adviseKit(SNIPER, ctx(), allCastable("archer_sniper_shot"))).toBeUndefined();
  });
});

describe("shadow", () => {
  it("hooks inside the band", () => {
    expect(adviseKit(SHADOW, ctx(), allCastable("archer_hook"))?.abilityName).toBe("archer_hook");
  });

  it("holds outside the band", () => {
    const far = ctx({ target: { pos: { x: 1300, y: 0 }, hpPct: 0.8, distance: 1300, stationary: false } });
    expect(adviseKit(SHADOW, far, allCastable("archer_hook"))).toBeUndefined();
  });
});

describe("demolitionist", () => {
  it("seeds explosive arrows by default", () => {
    expect(adviseKit(DEMO, ctx(), allCastable("archer_explosive_arrow", "archer_detonate"))?.abilityName).toBe("archer_explosive_arrow");
  });

  it("detonates a seeded cluster at kitTier >= 2", () => {
    const c = ctx({ plantedCharges: 2 });
    const plan = adviseKit(DEMO, c, allCastable("archer_explosive_arrow", "archer_detonate"));
    expect(plan?.abilityName).toBe("archer_detonate");
    expect(plan?.targetPos).toBeUndefined(); // no-target cast
  });

  it("keeps seeding (no detonate) at kitTier 1", () => {
    const c = ctx({ plantedCharges: 3, kitTier: 1 });
    expect(adviseKit(DEMO, c, allCastable("archer_explosive_arrow", "archer_detonate"))?.abilityName).toBe("archer_explosive_arrow");
  });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/bots/__tests__/kits.test.ts`
Expected: FAIL — cannot resolve `../kits/kitAdvisor`.

- [ ] **Step 4: Write the kit advisor modules**

Create `src/vscripts/bots/kits/kitAdvisor.ts`:

```ts
import { Vec2 } from "../vec";
import { adviseAssault } from "./assault";
import { adviseDemolitionist } from "./demolitionist";
import { adviseShadow } from "./shadow";
import { adviseSniper } from "./sniper";

/**
 * Per-class ability decisions for the ENGAGE state (design spec §Kit
 * advisors). Pure: context and ability castability arrive as plain data;
 * the returned CastPlan is executed by botAgent. Kit usage is gated by the
 * difficulty tier (kitTier 0 = basic arrow only, so no plan at all).
 */
export interface KitTarget {
    pos: Vec2;
    hpPct: number;
    distance: number;
    stationary: boolean;
}

export interface KitContext {
    selfHpPct: number;
    target?: KitTarget;
    /** Visible enemies within 350 units of the target (spread-shot value). */
    clusterCount: number;
    /** Own explosive charges planted near the target (Demolitionist combo). */
    plantedCharges: number;
    kitTier: 0 | 1 | 2 | 3;
}

export interface AbilityState {
    name: string;
    castable: boolean;
}

export interface CastPlan {
    abilityName: string;
    /** Point cast when set; no-target cast when omitted. */
    targetPos?: Vec2;
}

export type ClassAdvisor = (ctx: KitContext, abilities: AbilityState[]) => CastPlan | undefined;

export function isCastable(abilities: AbilityState[], name: string): boolean {
    return abilities.some(a => a.name === name && a.castable);
}

const HOLY_ARROW_FINISH_HP = 0.35;
const HOLY_ARROW_MAX_RANGE = 1800;

const KIT_BY_HERO: Record<string, ClassAdvisor> = {
    npc_dota_hero_windrunner_custom: adviseAssault,
    npc_dota_hero_mirana_custom: adviseSniper,
    npc_dota_hero_drow_ranger_custom: adviseShadow,
    npc_dota_hero_clinkz_custom: adviseDemolitionist,
};

export function adviseKit(heroUnitName: string, ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    if (ctx.kitTier < 1) return undefined;

    // Shared ult first: finish a low-HP target with Holy Arrow. Shadow never
    // has the ability, so its castable flag is simply always false.
    const t = ctx.target;
    if (
        t !== undefined &&
        t.hpPct <= HOLY_ARROW_FINISH_HP &&
        t.distance <= HOLY_ARROW_MAX_RANGE &&
        isCastable(abilities, "archer_holy_arrow")
    ) {
        return { abilityName: "archer_holy_arrow", targetPos: t.pos };
    }

    const advisor = KIT_BY_HERO[heroUnitName];
    return advisor ? advisor(ctx, abilities) : undefined;
}
```

Create `src/vscripts/bots/kits/assault.ts`:

```ts
import { AbilityState, CastPlan, KitContext, isCastable } from "./kitAdvisor";

/** Spread Shot: 3-arrow frontal cone — worth it up close or into a cluster. */
const SPREAD_MAX_RANGE = 900;
const SPREAD_CLUSTER = 2;

export function adviseAssault(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t || !isCastable(abilities, "archer_spread_shot")) return undefined;
    if (t.distance <= SPREAD_MAX_RANGE || ctx.clusterCount >= SPREAD_CLUSTER) {
        return { abilityName: "archer_spread_shot", targetPos: t.pos };
    }
    return undefined;
}
```

Create `src/vscripts/bots/kits/sniper.ts`:

```ts
import { AbilityState, CastPlan, KitContext, isCastable } from "./kitAdvisor";

/** Sniper Shot: high damage, long range — best on stationary or distant targets. */
const SNIPE_MIN_RANGE = 1400;

export function adviseSniper(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t || !isCastable(abilities, "archer_sniper_shot")) return undefined;
    if (t.stationary || t.distance >= SNIPE_MIN_RANGE) {
        return { abilityName: "archer_sniper_shot", targetPos: t.pos };
    }
    return undefined;
}
```

Create `src/vscripts/bots/kits/shadow.ts`:

```ts
import { AbilityState, CastPlan, KitContext, isCastable } from "./kitAdvisor";

/** Grapple hook: pull a target out of position — only useful in the mid band. */
const HOOK_MIN_RANGE = 600;
const HOOK_MAX_RANGE = 1100;

export function adviseShadow(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t || !isCastable(abilities, "archer_hook")) return undefined;
    if (t.distance >= HOOK_MIN_RANGE && t.distance <= HOOK_MAX_RANGE) {
        return { abilityName: "archer_hook", targetPos: t.pos };
    }
    return undefined;
}
```

Create `src/vscripts/bots/kits/demolitionist.ts`:

```ts
import { AbilityState, CastPlan, KitContext, isCastable } from "./kitAdvisor";

/**
 * Seed Explosive Arrows during the orbit, then Detonate once the target is
 * standing in a seeded cluster. The seed→detonate combo is gated to
 * kitTier >= 2 (design spec: "Combo gated to Hard+").
 */
const DETONATE_MIN_CHARGES = 2;

export function adviseDemolitionist(ctx: KitContext, abilities: AbilityState[]): CastPlan | undefined {
    const t = ctx.target;
    if (!t) return undefined;
    if (ctx.kitTier >= 2 && ctx.plantedCharges >= DETONATE_MIN_CHARGES && isCastable(abilities, "archer_detonate")) {
        return { abilityName: "archer_detonate" };
    }
    if (isCastable(abilities, "archer_explosive_arrow")) {
        return { abilityName: "archer_explosive_arrow", targetPos: t.pos };
    }
    return undefined;
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/bots/__tests__/kits.test.ts`
Expected: PASS (12 tests).

- [ ] **Step 6: Run whole suite + commit**

```bash
bun run test
git add src/vscripts/lib/explosiveCharges.ts src/vscripts/lib/__tests__/explosiveCharges.test.ts src/vscripts/bots/kits src/vscripts/bots/__tests__/kits.test.ts
git commit -m "feat(bots): per-class kit advisors + explosiveCharges.peek for detonate timing"
```

---

### Task 10: threat registry singleton + arrow launch hooks (engine)

**Files:**
- Create: `src/vscripts/bots/threatRegistrySingleton.ts`
- Modify: `src/vscripts/abilities/archer_arrow.ts`
- Modify: `src/vscripts/abilities/archer_spread_shot.ts`
- Modify: `src/vscripts/abilities/archer_sniper_shot.ts`
- Modify: `src/vscripts/abilities/archer_explosive_arrow.ts`
- Modify: `src/vscripts/abilities/archer_holy_arrow.ts`

**Interfaces:**
- Consumes: `ThreatRegistry` (Task 4).
- Produces: `export const threatRegistry: ThreatRegistry` — the single shared instance abilities write to and `Perception` (Task 11) reads from. Same pattern as `lib/explosiveChargeRegistrySingleton.ts`.

No vitest here (engine code) — verification is `bun run build:vscripts` compiling clean. The e2e smoke exercises it end-to-end in Task 15.

- [ ] **Step 1: Create the singleton**

Create `src/vscripts/bots/threatRegistrySingleton.ts`:

```ts
import { ThreatRegistry } from "./arrowTracker";

/**
 * Single shared threat registry: every arrow-firing ability tracks its
 * launch here, and the bot engine's Perception reads it. Split into its own
 * module (same pattern as lib/explosiveChargeRegistrySingleton) so ability
 * files and bot files import the exact same instance.
 */
export const threatRegistry = new ThreatRegistry();
```

- [ ] **Step 2: Hook `archer_arrow`**

In `src/vscripts/abilities/archer_arrow.ts`, add the import at the top:

```ts
import { threatRegistry } from "../bots/threatRegistrySingleton";
```

In `OnSpellStart`, immediately after the `ProjectileManager.CreateLinearProjectile({...})` call, add:

```ts
        threatRegistry.track({
            kind: "arrow",
            abilityName: "archer_arrow",
            casterPlayerId: caster.GetPlayerOwnerID(),
            origin: { x: origin.x + dir.x * 60, y: origin.y + dir.y * 60 },
            dir: { x: dir.x, y: dir.y },
            speed: this.GetSpecialValueFor("speed"),
            distance: this.GetSpecialValueFor("range"),
            radius: 70,
            firedAt: GameRules.GetGameTime(),
        });
```

- [ ] **Step 3: Hook `archer_spread_shot`**

Same import. Inside the `for (const angleDeg of SPREAD_ANGLES_DEGREES)` loop, after `CreateLinearProjectile`, add (note: uses the rotated per-arrow `dir` and the hoisted `speed`/`range` locals):

```ts
            threatRegistry.track({
                kind: "arrow",
                abilityName: "archer_spread_shot",
                casterPlayerId: caster.GetPlayerOwnerID(),
                origin: { x: origin.x + dir.x * 60, y: origin.y + dir.y * 60 },
                dir: { x: dir.x, y: dir.y },
                speed,
                distance: range,
                radius: 65,
                firedAt: GameRules.GetGameTime(),
            });
```

- [ ] **Step 4: Hook `archer_sniper_shot` and `archer_explosive_arrow`**

Same import in each. After each file's `CreateLinearProjectile` call, add the same block with the right ability name and radius (sniper radius 60, explosive radius 65):

```ts
        threatRegistry.track({
            kind: "arrow",
            abilityName: "archer_sniper_shot", // "archer_explosive_arrow" in that file
            casterPlayerId: caster.GetPlayerOwnerID(),
            origin: { x: origin.x + dir.x * 60, y: origin.y + dir.y * 60 },
            dir: { x: dir.x, y: dir.y },
            speed: this.GetSpecialValueFor("speed"),
            distance: this.GetSpecialValueFor("range"),
            radius: 60, // 65 for explosive
            firedAt: GameRules.GetGameTime(),
        });
```

- [ ] **Step 5: Hook `archer_holy_arrow` as a zone threat**

Same import. In `OnSpellStart`, after the `caster.EmitSound(...)` line (before the `Timers.CreateTimer`), add:

```ts
        threatRegistry.track({
            kind: "zone",
            abilityName: "archer_holy_arrow",
            casterPlayerId: caster.GetPlayerOwnerID(),
            center: { x: point.x, y: point.y },
            radius,
            impactAt: GameRules.GetGameTime() + impactDelay,
            firedAt: GameRules.GetGameTime(),
        });
```

- [ ] **Step 6: Compile + run suite + commit**

Run: `bun run build:vscripts`
Expected: exit 0, no TS errors.

```bash
bun run test
git add src/vscripts/bots/threatRegistrySingleton.ts src/vscripts/abilities/archer_arrow.ts src/vscripts/abilities/archer_spread_shot.ts src/vscripts/abilities/archer_sniper_shot.ts src/vscripts/abilities/archer_explosive_arrow.ts src/vscripts/abilities/archer_holy_arrow.ts
git commit -m "feat(bots): arrow abilities register launches in the shared threat registry"
```

---

### Task 11: `perception.ts` — world snapshot builder (engine)

**Files:**
- Create: `src/vscripts/bots/perception.ts`

**Interfaces:**
- Consumes: `ThreatRegistry`, `ThreatRecord` (Task 4); `perceivedThreats` (Task 6); vec ops (Task 1).
- Produces:
  - `interface EnemyInfo { playerId: PlayerID; pos: Vec2; vel: Vec2; hpPct: number; distance: number }`
  - `interface BotSnapshot { now: number; selfPos: Vec2; selfHpPct: number; selfManaPct: number; gold: number; enemies: EnemyInfo[]; threats: ThreatRecord[]; shopPos?: Vec2; insideShopZone: boolean }` — `enemies` sorted nearest-first
  - `class Perception { constructor(registry: ThreatRegistry); updateTracks(): void; snapshotFor(hero, playerId, reactionMs, insideShopZone): BotSnapshot }`

Engine code — compile-verified (`bun run build:vscripts`), exercised by the smoke.

- [ ] **Step 1: Write implementation**

Create `src/vscripts/bots/perception.ts`:

```ts
import { ThreatRecord, ThreatRegistry } from "./arrowTracker";
import { perceivedThreats } from "./dodge";
import { Vec2, dist, scale, sub, vec } from "./vec";

/**
 * Engine→plain-data boundary: builds the world snapshot a BotAgent thinks
 * about. Everything downstream of here is pure and vitest-tested; nothing
 * upstream of here needs mocking.
 *
 * Fair perception: enemy visibility goes through the real fog check
 * (CanEntityBeSeenByMyTeam) — bots never wallhack. Velocity is estimated by
 * position deltas between engine ticks (updateTracks is called once per
 * BotEngine tick, before any agent thinks).
 */
export interface EnemyInfo {
    playerId: PlayerID;
    pos: Vec2;
    vel: Vec2;
    hpPct: number;
    distance: number;
}

export interface BotSnapshot {
    now: number;
    selfPos: Vec2;
    selfHpPct: number;
    selfManaPct: number;
    gold: number;
    /** Visible enemies, sorted nearest-first. */
    enemies: EnemyInfo[];
    /** Threats this bot can perceive (reaction-delay + ownership filtered). */
    threats: ThreatRecord[];
    shopPos?: Vec2;
    insideShopZone: boolean;
}

const MAX_PLAYER_SLOTS = 24;
const SHOP_ENTITY_NAME = "archer_wars_shop_zone";

interface Track {
    pos: Vec2;
    vel: Vec2;
    time: number;
}

export class Perception {
    private tracks = new Map<PlayerID, Track>();

    constructor(private readonly registry: ThreatRegistry) {}

    /** Called once per engine tick, before any agent thinks. */
    updateTracks(): void {
        const now = GameRules.GetGameTime();
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            const hero = PlayerResource.GetSelectedHeroEntity(playerId);
            if (!hero || hero.IsNull() || !hero.IsAlive()) {
                this.tracks.delete(playerId);
                continue;
            }
            const origin = hero.GetAbsOrigin();
            const pos = vec(origin.x, origin.y);
            const prev = this.tracks.get(playerId);
            const vel = prev && now > prev.time ? scale(sub(pos, prev.pos), 1 / (now - prev.time)) : vec(0, 0);
            this.tracks.set(playerId, { pos, vel, time: now });
        }
    }

    snapshotFor(
        hero: CDOTA_BaseNPC_Hero,
        playerId: PlayerID,
        reactionMs: number,
        insideShopZone: boolean,
    ): BotSnapshot {
        const now = GameRules.GetGameTime();
        const selfOrigin = hero.GetAbsOrigin();
        const selfPos = vec(selfOrigin.x, selfOrigin.y);

        const enemies: EnemyInfo[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const enemyId = id as PlayerID;
            if (enemyId === playerId || !PlayerResource.IsValidPlayerID(enemyId)) continue;
            const enemy = PlayerResource.GetSelectedHeroEntity(enemyId);
            if (!enemy || enemy.IsNull() || !enemy.IsAlive()) continue;
            if (!hero.CanEntityBeSeenByMyTeam(enemy)) continue; // real fog — no wallhacks
            const track = this.tracks.get(enemyId);
            const enemyOrigin = enemy.GetAbsOrigin();
            const pos = vec(enemyOrigin.x, enemyOrigin.y);
            enemies.push({
                playerId: enemyId,
                pos,
                vel: track ? track.vel : vec(0, 0),
                hpPct: enemy.GetHealthPercent() / 100,
                distance: dist(selfPos, pos),
            });
        }
        enemies.sort((a, b) => a.distance - b.distance);

        const shopEntity = Entities.FindByName(undefined, SHOP_ENTITY_NAME);
        const shopOrigin = shopEntity?.GetAbsOrigin();

        return {
            now,
            selfPos,
            selfHpPct: hero.GetHealthPercent() / 100,
            selfManaPct: hero.GetMaxMana() > 0 ? hero.GetMana() / hero.GetMaxMana() : 0,
            gold: PlayerResource.GetGold(playerId),
            enemies,
            threats: perceivedThreats(this.registry.live(now), playerId, now, reactionMs),
            shopPos: shopOrigin ? vec(shopOrigin.x, shopOrigin.y) : undefined,
            insideShopZone,
        };
    }
}
```

- [ ] **Step 2: Compile + commit**

Run: `bun run build:vscripts`
Expected: exit 0. (If `GetHealthPercent` is flagged by types, substitute `hero.GetHealth() / hero.GetMaxHealth()` — same value, both are real API.)

```bash
bun run test
git add src/vscripts/bots/perception.ts
git commit -m "feat(bots): perception — fog-respecting world snapshots with velocity tracks"
```

---

### Task 12: `botAgent.ts` — FSM + reflex layer (engine)

**Files:**
- Create: `src/vscripts/bots/botAgent.ts`

**Interfaces:**
- Consumes: everything from Tasks 1–9, 11; `ShopZone` (`isPlayerInside`); `canPurchase` from `lib/shopEligibility`; `explosiveChargeRegistry` singleton.
- Produces: `class BotAgent { constructor(playerId, params: DifficultyParams, persona: BotPersona, perception: Perception, shopZone: ShopZone, rng?: () => number); think(): void; params: DifficultyParams }` — `BotEngine` (Task 13) constructs one per fake client and calls `think()` on its cadence.

Engine code — compile-verified; behavior exercised by the smoke + manual play.

- [ ] **Step 1: Write implementation**

Create `src/vscripts/bots/botAgent.ts`:

```ts
import { canPurchase } from "../lib/shopEligibility";
import { explosiveChargeRegistry } from "../lib/explosiveChargeRegistrySingleton";
import { ShopZone } from "../systems/shopZone";
import { applyAimError, interceptPoint } from "./aim";
import { DifficultyParams } from "./difficulty";
import { DodgeAssessment, assessThreat, mostUrgent } from "./dodge";
import { AbilityState, CastPlan, adviseKit } from "./kits/kitAdvisor";
import { BotSnapshot, EnemyInfo, Perception } from "./perception";
import { BotPersona } from "./persona";
import { nextPurchase, shouldShop } from "./shopBrain";
import { selectTarget } from "./targetSelect";
import { Vec2, add, dist, len, normalize, rotate, scale, sub, vec } from "./vec";

/**
 * One bot = one BotAgent (design spec §FSM states): a reflex layer that can
 * interrupt with a dodge/Fade, then a macro FSM (HUNT/ENGAGE/RETREAT/SHOP).
 * All decisions delegate to the pure, tested modules; this file only
 * translates snapshots in and hero orders out.
 */
type BotState = "hunt" | "engage" | "retreat" | "shop";

const ENGAGE_BAND = 900;
const SNIPER_BAND = 1400;
const SNIPER_HERO = "npc_dota_hero_mirana_custom";
const DODGE_LOCK_SECONDS = 0.4;
const WAYPOINT_REACHED = 200;
const HUNT_RANGE = 2500;
const ORBIT_STEP_RADIANS = 0.45;
const CLUSTER_RADIUS = 350;
const DETONATE_NEAR_TARGET = 300;
const KIT_ABILITY_NAMES = [
    "archer_spread_shot",
    "archer_sniper_shot",
    "archer_hook",
    "archer_explosive_arrow",
    "archer_detonate",
    "archer_holy_arrow",
];

export class BotAgent {
    public params: DifficultyParams;
    private state: BotState = "hunt";
    private currentTargetId?: PlayerID;
    private dodgeLockUntil = 0;
    private holdFireUntil = 0;
    private waypoint?: Vec2;
    private lastSeenEnemyPos?: Vec2;

    constructor(
        public readonly playerId: PlayerID,
        params: DifficultyParams,
        private readonly persona: BotPersona,
        private readonly perception: Perception,
        private readonly shopZone: ShopZone,
        private readonly rng: () => number = () => RandomFloat(0, 1),
    ) {
        this.params = params;
    }

    think(): void {
        const hero = PlayerResource.GetSelectedHeroEntity(this.playerId);
        if (!hero || hero.IsNull() || !hero.IsAlive()) return; // respawn pending or class swap in flight
        const snap = this.perception.snapshotFor(
            hero,
            this.playerId,
            this.params.reactionMs,
            this.shopZone.isPlayerInside(this.playerId),
        );

        if (snap.now < this.dodgeLockUntil) return; // let the dodge order run
        if (this.reflex(hero, snap)) return;

        this.state = this.nextState(hero, snap);
        if (this.state === "engage") this.engage(hero, snap);
        else if (this.state === "retreat") this.retreat(hero, snap);
        else if (this.state === "shop") this.shop(hero, snap);
        else this.hunt(hero, snap);
    }

    // ---- reflex layer -------------------------------------------------

    private reflex(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): boolean {
        const assessments: DodgeAssessment[] = [];
        for (const t of snap.threats) {
            const a = assessThreat(t, snap.selfPos, snap.now);
            if (a) assessments.push(a);
        }
        const urgent = mostUrgent(assessments);
        if (!urgent) return false;

        if (this.shouldFade(snap, assessments)) {
            const fade = hero.FindAbilityByName("archer_fade");
            if (fade && fade.IsFullyCastable()) {
                hero.CastAbilityNoTarget(fade, this.playerId);
                return true;
            }
        }

        if (this.rng() >= this.params.dodgeChance) return false;
        hero.MoveToPosition(this.groundVector(urgent.escape));
        this.dodgeLockUntil = snap.now + DODGE_LOCK_SECONDS;
        return true;
    }

    private shouldFade(snap: BotSnapshot, assessments: DodgeAssessment[]): boolean {
        const rule = this.params.fadeRule;
        if (rule === "never") return false;
        if (rule === "lowHp") return snap.selfHpPct <= 0.35;
        // bigThreat: a volley (2+ simultaneous threats) or an unescapable zone.
        const big =
            assessments.length >= 2 ||
            assessments.some(a => a.record.kind === "zone" && a.timeToImpact < 0.3);
        if (rule === "bigThreat") return big;
        // optimal: also when the arrow is too close to outrun.
        return big || assessments.some(a => a.timeToImpact < 0.25);
    }

    // ---- macro FSM -----------------------------------------------------

    private nextState(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): BotState {
        let threshold = this.params.retreatHpPct;
        if (this.params.dynamicRetreat && snap.enemies.length >= 2) {
            threshold = Math.min(0.5, threshold + 0.1); // outnumbered → leave earlier
        }
        if (snap.selfHpPct <= threshold && snap.enemies.length > 0) return "retreat";

        const next = nextPurchase(this.ownedItems(hero), this.params.shoppingTier);
        if (shouldShop(snap.gold, next) && (snap.enemies.length === 0 || snap.insideShopZone)) return "shop";

        if (snap.enemies.length > 0) return "engage";
        return "hunt";
    }

    private engage(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): void {
        const targetId = selectTarget(
            snap.selfPos,
            snap.enemies.map(e => ({ id: e.playerId, pos: e.pos, hpPct: e.hpPct })),
            this.currentTargetId,
        ) as PlayerID | undefined;
        if (targetId === undefined) return this.hunt(hero, snap);

        if (targetId !== this.currentTargetId) {
            this.currentTargetId = targetId;
            // Human target-switch pause: 200-400 ms of movement without firing.
            this.holdFireUntil = snap.now + 0.2 + this.rng() * 0.2;
        }
        const enemy = snap.enemies.find(e => e.playerId === targetId);
        if (!enemy) return;
        this.lastSeenEnemyPos = enemy.pos;

        this.orbit(hero, snap, enemy);
        if (snap.now < this.holdFireUntil) return;

        const plan = adviseKit(hero.GetUnitName(), this.kitContext(hero, snap, enemy), this.abilityStates(hero));
        if (plan) return this.executeCast(hero, snap, plan);
        this.fireArrow(hero, snap, enemy);
    }

    private retreat(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): void {
        this.currentTargetId = undefined;
        let away = vec(0, 0);
        for (const e of snap.enemies) away = add(away, normalize(sub(snap.selfPos, e.pos)));
        hero.MoveToPosition(this.groundVector(add(snap.selfPos, scale(normalize(away), 600))));

        if (this.params.fadeRule !== "never" && snap.selfHpPct <= 0.25) {
            const fade = hero.FindAbilityByName("archer_fade");
            if (fade && fade.IsFullyCastable()) hero.CastAbilityNoTarget(fade, this.playerId);
        }
        // Hard/Unfair kite: keep firing at the nearest chaser while fleeing.
        if (this.params.kitTier >= 2 && snap.enemies.length > 0) {
            this.fireArrow(hero, snap, snap.enemies[0]);
        }
    }

    private shop(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): void {
        const next = nextPurchase(this.ownedItems(hero), this.params.shoppingTier);
        if (!next) return this.hunt(hero, snap);
        if (!snap.insideShopZone) {
            if (snap.shopPos) hero.MoveToPosition(this.groundVector(snap.shopPos));
            return;
        }
        // Same rule humans face (systems/shopPurchase.ts): in zone + enough gold.
        if (canPurchase({ insideShopZone: true, gold: snap.gold, cost: next.cost })) {
            PlayerResource.SpendGold(this.playerId, next.cost, ModifyGoldReason.PURCHASE_ITEM);
            hero.AddItemByName(next.itemName);
        }
    }

    private hunt(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot): void {
        this.currentTargetId = undefined;

        if (this.locateAllowed(snap)) {
            const locate = hero.FindAbilityByName("archer_locate");
            if (locate && locate.IsFullyCastable()) hero.CastAbilityNoTarget(locate, this.playerId);
        }

        // Chase the last sighting first, then roam weighted-random waypoints.
        if (this.lastSeenEnemyPos) {
            if (dist(snap.selfPos, this.lastSeenEnemyPos) < WAYPOINT_REACHED) {
                this.lastSeenEnemyPos = undefined;
            } else {
                hero.MoveToPosition(this.groundVector(this.lastSeenEnemyPos));
                return;
            }
        }
        if (!this.waypoint || dist(snap.selfPos, this.waypoint) < WAYPOINT_REACHED) {
            this.waypoint = vec((this.rng() * 2 - 1) * HUNT_RANGE, (this.rng() * 2 - 1) * HUNT_RANGE);
        }
        hero.MoveToPosition(this.groundVector(this.waypoint));
    }

    private locateAllowed(snap: BotSnapshot): boolean {
        const rule = this.params.locateRule;
        if (rule === "never") return false;
        if (rule === "noVisibleEnemy") return snap.enemies.length === 0;
        return true; // offCooldown / hunting — hunt state implies both
    }

    // ---- combat helpers ------------------------------------------------

    /** Strafe-orbit: move to a point rotated around the target at the preferred band. */
    private orbit(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, enemy: EnemyInfo): void {
        const band = hero.GetUnitName() === SNIPER_HERO ? SNIPER_BAND : ENGAGE_BAND;
        const preferred = (band + this.persona.rangeOffset) * (2 - this.persona.aggression);
        // Sniper Take Aim: hold still in band when nothing threatens.
        if (
            hero.GetUnitName() === SNIPER_HERO &&
            snap.threats.length === 0 &&
            Math.abs(enemy.distance - preferred) < 150
        ) {
            return;
        }
        const toSelf = normalize(sub(snap.selfPos, enemy.pos));
        const dest = add(enemy.pos, scale(rotate(toSelf, ORBIT_STEP_RADIANS * this.persona.orbitDir), preferred));
        hero.MoveToPosition(this.groundVector(dest));
    }

    private fireArrow(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, enemy: EnemyInfo): void {
        const arrow = hero.FindAbilityByName("archer_arrow");
        if (!arrow || !arrow.IsFullyCastable()) return;
        const speed = arrow.GetSpecialValueFor("speed");
        let aimAt = enemy.pos;
        if (this.params.leadPrediction === "linear") {
            aimAt = interceptPoint(snap.selfPos, enemy.pos, enemy.vel, speed);
        } else if (this.params.leadPrediction === "jitter") {
            // Humans don't fully trust a juking target's velocity — damp it.
            aimAt = interceptPoint(snap.selfPos, enemy.pos, scale(enemy.vel, 0.8), speed);
        }
        const withError = applyAimError(snap.selfPos, aimAt, this.params.aimErrorSigmaDeg, this.rng);
        hero.CastAbilityOnPosition(this.groundVector(withError), arrow, this.playerId);
    }

    private executeCast(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, plan: CastPlan): void {
        const ability = hero.FindAbilityByName(plan.abilityName);
        if (!ability || !ability.IsFullyCastable()) return;
        if (plan.targetPos) {
            const withError = applyAimError(snap.selfPos, plan.targetPos, this.params.aimErrorSigmaDeg, this.rng);
            hero.CastAbilityOnPosition(this.groundVector(withError), ability, this.playerId);
        } else {
            hero.CastAbilityNoTarget(ability, this.playerId);
        }
    }

    private kitContext(hero: CDOTA_BaseNPC_Hero, snap: BotSnapshot, enemy: EnemyInfo) {
        const clusterCount = snap.enemies.filter(e => dist(e.pos, enemy.pos) <= CLUSTER_RADIUS).length;
        const plantedCharges = explosiveChargeRegistry
            .peek(hero.entindex())
            .filter(c => dist(vec(c.x, c.y), enemy.pos) <= DETONATE_NEAR_TARGET).length;
        return {
            selfHpPct: snap.selfHpPct,
            target: {
                pos: enemy.pos,
                hpPct: enemy.hpPct,
                distance: enemy.distance,
                stationary: len(enemy.vel) < 50,
            },
            clusterCount,
            plantedCharges,
            kitTier: this.params.kitTier,
        };
    }

    private abilityStates(hero: CDOTA_BaseNPC_Hero): AbilityState[] {
        return KIT_ABILITY_NAMES.map(name => {
            const ability = hero.FindAbilityByName(name);
            return { name, castable: ability !== undefined && ability.IsFullyCastable() };
        });
    }

    private ownedItems(hero: CDOTA_BaseNPC_Hero): string[] {
        const names: string[] = [];
        for (let slot = 0; slot < 9; slot++) {
            const item = hero.GetItemInSlot(slot);
            if (item) names.push(item.GetAbilityName());
        }
        return names;
    }

    private groundVector(p: Vec2): Vector {
        return GetGroundPosition(Vector(p.x, p.y, 0), undefined);
    }
}
```

- [ ] **Step 2: Compile + commit**

Run: `bun run build:vscripts`
Expected: exit 0. (`GetItemInSlot(slot)` takes `0..8` for the 9 inventory slots; `FindAbilityByName` returns `CDOTABaseAbility | undefined` in these typings — if strict-null complains about the comparison, adjust to a local `const ability = ...; castable: ability != null && ability.IsFullyCastable()`.)

```bash
bun run test
git add src/vscripts/bots/botAgent.ts
git commit -m "feat(bots): BotAgent — reflex dodge/fade layer + hunt/engage/retreat/shop FSM"
```

---

### Task 13: `botEngine.ts` + `systems/difficultyChat.ts` (engine)

**Files:**
- Create: `src/vscripts/bots/botEngine.ts`
- Create: `src/vscripts/systems/difficultyChat.ts`

**Interfaces:**
- Consumes: `BotAgent` (Task 12), `Perception` (Task 11), `threatRegistry` (Task 10), `difficultyFromConvar`/`DifficultyParams`/`DIFFICULTY_ORDER`/`parseDifficultyCommand` (Task 2), `personaFor` (Task 3), `ShopZone`.
- Produces:
  - `class BotEngine { constructor(shopZone: ShopZone, profileOverride?: DifficultyParams); addBot(playerId: PlayerID): void; start(): void }` — consumed by `e2eBots.ts` (Task 14)
  - `class DifficultyChat { constructor() }` — self-contained system, constructed by `GameMode` (Task 14)

- [ ] **Step 1: Write `botEngine.ts`**

Create `src/vscripts/bots/botEngine.ts`:

```ts
import { ShopZone } from "../systems/shopZone";
import { BotAgent } from "./botAgent";
import { DifficultyParams, difficultyFromConvar } from "./difficulty";
import { Perception } from "./perception";
import { personaFor } from "./persona";
import { threatRegistry } from "./threatRegistrySingleton";

/**
 * Owns the bot roster and think cadence (design spec §Architecture).
 * One Perception (shared velocity tracks), one BotAgent per fake client,
 * each on its own persona-jittered timer so nine bots never act in
 * lockstep. Difficulty resolves from `archer_wars_bot_difficulty` at
 * addBot time unless a profile override (e2e smoke) is supplied.
 */
const BASE_THINK_INTERVAL = 0.25;

export class BotEngine {
    private readonly perception = new Perception(threatRegistry);
    private readonly agents = new Map<PlayerID, BotAgent>();
    private started = false;

    constructor(
        private readonly shopZone: ShopZone,
        private readonly profileOverride?: DifficultyParams,
    ) {}

    addBot(playerId: PlayerID): void {
        if (this.agents.has(playerId)) return;
        const params = this.profileOverride ?? difficultyFromConvar(Convars.GetInt("archer_wars_bot_difficulty") ?? 1);
        this.agents.set(playerId, new BotAgent(playerId, params, personaFor(playerId), this.perception, this.shopZone));
        print(`[BOTS] agent added: player ${playerId} difficulty ${params.name}`);
    }

    /** Starts all think timers. Idempotent. */
    start(): void {
        if (this.started) return;
        this.started = true;
        // Shared velocity tracks tick once per base interval, before agents.
        Timers.CreateTimer(BASE_THINK_INTERVAL, () => {
            this.perception.updateTracks();
            return BASE_THINK_INTERVAL;
        });
        for (const [playerId, agent] of this.agents) {
            const interval = BASE_THINK_INTERVAL * personaFor(playerId).thinkJitter;
            Timers.CreateTimer(interval + 0.01 * playerId, () => {
                agent.think();
                return interval;
            });
        }
        print(`[BOTS] engine started: ${this.agents.size} agent(s)`);
    }
}
```

- [ ] **Step 2: Write `difficultyChat.ts`**

Create `src/vscripts/systems/difficultyChat.ts`:

```ts
import { DIFFICULTY_ORDER, parseDifficultyCommand } from "../bots/difficulty";

/**
 * War3-style host command: "-difficulty easy|medium|hard|unfair" in all-chat
 * before the horn sets `archer_wars_bot_difficulty`. Bots read the convar
 * when the engine seats them at GAME_IN_PROGRESS, so pre-horn is exactly the
 * window where the command can still take effect. Host = first connected
 * human (design spec §Difficulty model).
 */
const MAX_PLAYER_SLOTS = 24;

export class DifficultyChat {
    constructor() {
        ListenToGameEvent("player_chat", event => this.onChat(event), undefined);
    }

    private onChat(event: PlayerChatEvent): void {
        const tier = parseDifficultyCommand(event.text);
        if (!tier) return;
        if (GameRules.State_Get() > GameState.PRE_GAME) {
            GameRules.SendCustomMessage("Bot difficulty can only be changed before the horn.", 0, 0);
            return;
        }
        if (event.playerid !== this.hostPlayerId()) return;
        Convars.SetInt("archer_wars_bot_difficulty", DIFFICULTY_ORDER.indexOf(tier));
        GameRules.SendCustomMessage(`Bot difficulty set to ${tier}.`, 0, 0);
        print(`[BOTS] difficulty set to ${tier} by host (player ${event.playerid})`);
    }

    /** First connected human PlayerID. */
    private hostPlayerId(): PlayerID | undefined {
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (PlayerResource.IsFakeClient(playerId)) continue;
            return playerId;
        }
        return undefined;
    }
}
```

- [ ] **Step 3: Compile + commit**

Run: `bun run build:vscripts`
Expected: exit 0. (`SendCustomMessage(message, team, value)` — if the typings want different arity, use `GameRules.SendCustomMessage(text, 0, 0)` exactly as typed in `api.generated.d.ts`, or fall back to `print` + keep going; the message is a nicety.)

```bash
bun run test
git add src/vscripts/bots/botEngine.ts src/vscripts/systems/difficultyChat.ts
git commit -m "feat(bots): BotEngine roster/cadence + host -difficulty chat command"
```

---

### Task 14: rewire `e2eBots.ts` + `GameMode` (engine)

**Files:**
- Modify: `src/vscripts/systems/e2eBots.ts`
- Modify: `src/vscripts/GameMode.ts`

**Interfaces:**
- Consumes: `BotEngine` (Task 13), `E2E_SMOKE_PROFILE` (Task 2), `ClassSelect`, `ShopZone`, `DifficultyChat` (Task 13).
- Produces: `E2EBots` keeps its public surface — `constructor(classSelect: ClassSelect, shopZone: ShopZone)`, `start()`, `startFill()`, plus unchanged exports `e2eEnabled()`, `e2eKillTarget()`. GameMode is the only consumer.

- [ ] **Step 1: Rewrite `e2eBots.ts`**

Replace the entire contents of `src/vscripts/systems/e2eBots.ts` with:

```ts
/**
 * Bot harness with two entry points sharing one driver (the real BotEngine):
 *
 *  - e2e mode (`start()`): tools-only + `archer_wars_e2e` convar. Fills the
 *    lobby and runs the full spawn -> arrow -> kill -> score -> respawn ->
 *    win loop unattended inside a headless smoke test. Uses the
 *    deterministic E2E_SMOKE_PROFILE (max aggression, no dodge/shop/retreat)
 *    so runs stay bounded while still exercising real aim + kit casts.
 *
 *  - fill mode (`startFill()`): real matches. War3-style arena fill — when
 *    the lobby has empty FFA slots (and `archer_wars_fill_bots` is enabled,
 *    default on) bots populate them, driven at the host-selected difficulty
 *    (`archer_wars_bot_difficulty`, or the pre-horn `-difficulty` chat
 *    command). Bots never earn ranked stats (fake clients).
 *
 * The engine ONLY ever drives fake clients — human heroes are never
 * order-driven, in either mode.
 *
 * Convars:
 *   archer_wars_e2e             1 to engage the e2e harness (default 0, tools only)
 *   archer_wars_e2e_kills       win threshold override for bounded smoke runs
 *   archer_wars_fill_bots       1 (default) to fill empty slots in real matches
 *   archer_wars_bot_difficulty  0 easy / 1 medium (default) / 2 hard / 3 unfair
 */
import { BotEngine } from "../bots/botEngine";
import { E2E_SMOKE_PROFILE } from "../bots/difficulty";
import { ClassSelect } from "./classSelect";
import { ShopZone } from "./shopZone";

const MAX_PLAYER_SLOTS = 24;
const FFA_SLOTS = 10;

export function e2eEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e") ?? 0) > 0;
}

function fillBotsEnabled(): boolean {
    // Default ON when the convar is missing (process-less contexts) — the
    // convar exists to switch fill OFF, so absence must not disable it.
    const value = Convars.GetInt("archer_wars_fill_bots");
    return value === undefined || value > 0;
}

/** Real win threshold unless a smaller smoke override is set via convar. */
export function e2eKillTarget(fallback: number): number {
    if (!e2eEnabled()) return fallback;
    const override = Convars.GetInt("archer_wars_e2e_kills") ?? 0;
    return override > 0 ? override : fallback;
}

export class E2EBots {
    private started = false;

    constructor(
        private readonly classSelect: ClassSelect,
        private readonly shopZone: ShopZone,
    ) {}

    /** e2e harness entry (tools + convar). Idempotent. */
    public start(): void {
        if (this.started || !e2eEnabled()) return;
        this.started = true;
        print("[E2E] harness engaged — populating bots");
        this.populateAndDrive();
    }

    /**
     * Real-match arena fill (War3 style): populate bots into empty FFA slots
     * unless disabled. Idempotent with start() — e2e takes precedence.
     */
    public startFill(): void {
        if (this.started) return;
        if (e2eEnabled()) return; // start() owns e2e runs
        if (!fillBotsEnabled()) return;
        if (this.seatedCount() >= FFA_SLOTS) return;
        this.started = true;
        print("[BOTS] filling empty arena slots with bots");
        this.populateAndDrive();
    }

    private populateAndDrive(): void {
        // Bots seat as real players (PlayerIDs assigned), so entity_killed
        // credit resolves. SetCustomGameForceHero spawns them all as the
        // default archer; we then exercise the real class-select path by
        // auto-picking a random archer for each fake client.
        SendToServerConsole("dota_bot_populate");
        // Give the engine a few seconds to seat bots + spawn heroes.
        Timers.CreateTimer(5, () => this.assignClasses());
        Timers.CreateTimer(6, () => this.driveWithEngine());
    }

    private seatedCount(): number {
        let count = 0;
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            if (PlayerResource.IsValidPlayerID(id as PlayerID)) count++;
        }
        return count;
    }

    private assignClasses(): void {
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            // Humans pick their own class via the overlay — only fake
            // clients get an auto-pick.
            if (!PlayerResource.IsFakeClient(playerId)) continue;
            this.classSelect.autoPickRandom(playerId);
        }
        print("[E2E] classes auto-assigned");
    }

    private driveWithEngine(): void {
        const engine = new BotEngine(this.shopZone, e2eEnabled() ? E2E_SMOKE_PROFILE : undefined);
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue; // never drive humans
            engine.addBot(playerId);
        }
        engine.start();
    }
}
```

- [ ] **Step 2: Wire `GameMode.ts`**

Three edits in `src/vscripts/GameMode.ts`:

1. Add the import (next to the other systems imports):

```ts
import { DifficultyChat } from "./systems/difficultyChat";
```

2. In `Activate`, after the `archer_wars_fill_bots` registration, add:

```ts
        Convars.RegisterConvar("archer_wars_bot_difficulty", "1", "Bot difficulty: 0 easy, 1 medium, 2 hard, 3 unfair", ConVarFlags.NONE);
```

3. Update the field initializer and constructor:

Replace:

```ts
    private e2eBots = new E2EBots(this.classSelect);
```

with:

```ts
    private e2eBots = new E2EBots(this.classSelect, this.shopZone);
```

In the constructor, after `new HeroPick();`, add:

```ts
        // Host's pre-horn "-difficulty <tier>" chat command (bots read the
        // convar when the engine seats them at GAME_IN_PROGRESS).
        new DifficultyChat();
```

- [ ] **Step 3: Compile + run suite + commit**

Run: `bun run build:vscripts`
Expected: exit 0.

Run: `bun run test`
Expected: all tests pass.

```bash
git add src/vscripts/systems/e2eBots.ts src/vscripts/GameMode.ts
git commit -m "feat(bots): e2e + fill modes drive the real BotEngine; difficulty convar + chat wiring"
```

---

### Task 15: full verification

**Files:** none created — verification only.

- [ ] **Step 1: Whole test suite**

Run: `bun run test`
Expected: all files pass — the 6 pre-existing suites plus the 8 new bot suites (vec, difficulty, persona, arrowTracker, aim, dodge, targetSelect, shopBrain, kits, explosiveCharges extension).

- [ ] **Step 2: Full build (both tsc targets)**

Run: `bun run build`
Expected: exit 0 for both `build:panorama` and `build:vscripts`.

- [ ] **Step 3: Headless smoke (best-effort)**

The repo's smoke runs on a Windows VM (`scripts/vm-smoke.ps1`) — not runnable from this macOS session. If a VM is available, run it there; the pass criterion is unchanged (match reaches a win with `archer_wars_e2e 1`). Otherwise note in the final report that the smoke must be run before merge, and that the e2e profile change (crude loop → real engine) is the main regression risk to watch: bots must still reliably kill each other. If the smoke stalls (kills too slow), the tunable is `E2E_SMOKE_PROFILE` — raise `kitTier` to 1 (already) and confirm `retreatHpPct: 0` / `dodgeChance: 0` survived.

- [ ] **Step 4: Manual play checklist (tools mode, human vs Hard bots)**

For a later interactive session — not automatable here:
- bots visibly strafe-dodge arrows;
- class abilities fire (spread cones, hooks, explosive+detonate combos);
- bots walk to the center shop and come out with boots;
- no lockstep movement (bots orbit in different directions/ranges);
- `-difficulty easy` pre-horn makes them clearly worse.

- [ ] **Step 5: Final commit if anything changed**

```bash
git status --short
# commit any stragglers, then:
git log --oneline feat/class-select..HEAD
```

Expected: ~15 commits, one per task.

---

## Self-Review Notes (already applied)

- **Spec coverage:** difficulty table → Task 2; perception/arrow tracking → Tasks 4, 10, 11; reflex layer → Tasks 6, 12; FSM states → Task 12; kit advisors → Task 9; humanizer → Tasks 3, 12 (switch pause, orbit jitter, persona); shop → Tasks 8, 12; integration/convar/chat → Tasks 13, 14; testing → every pure task + Task 15. Out-of-scope items from the spec have no tasks (correct).
- **Type consistency:** `ThreatRecord`/`ArrowThreatRecord`/`ZoneThreatRecord` names match across Tasks 4, 6, 10, 11; `DifficultyParams` fields used in Task 12 all exist in Task 2; `CastPlan`/`KitContext` match between Tasks 9 and 12; `E2EBots` constructor arity matches between Tasks 13→14 and GameMode.
- **Known engine-API risk spots** (each has a fallback noted inline): `Math.imul` under tstl (Task 3), `GetHealthPercent` (Task 11), `SendCustomMessage` arity (Task 13). All other API names were verified against `@moddota/dota-lua-types` 4.38.x during planning (`PlayerChatEvent.playerid`, `Convars.SetInt`, `CanEntityBeSeenByMyTeam`, `CastAbilityOnPosition`, `CastAbilityNoTarget`, `MoveToPosition`, `GetGroundPosition`).
