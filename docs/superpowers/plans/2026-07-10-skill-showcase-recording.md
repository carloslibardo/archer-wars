# Labeled Per-Class Skill Showcase + Fixed Match Director Camera — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Produce a watchable, labeled per-class skill showcase recording (camera on the caster, on-screen class/ability/hotkey label for all 42 class×slot casts) and fix the FFA match director camera so it follows the active fight instead of parking on an idle hero.

**Architecture:** A pure label/plan layer (`lib/showcaseLabels.ts`) maps the live ability bar → display label and enumerates the 42-cell matrix. A new server system (`systems/skillShowcase.ts`, tools-only convar) drives each class through its bar, publishing a caster-centered look-at point + label to one net table per cast; a Panorama consumer (`src/panorama/showcaseLabel.ts`) moves the recording camera and renders the label. The match director's `pickFocus` gains combat-activity awareness so it prefers fighting heroes. All decision/label logic is pure and vitest-tested; the game itself is exercised only on the GCP VM via `scripts/vm.sh`.

**Tech Stack:** TypeScript → Lua via TypeScriptToLua (`src/vscripts`, `tstl`); TypeScript → JS Panorama (`src/panorama`, `tsc`); Vitest (unit); PowerShell VM harness (`scripts/vm*.ps1`, `scripts/vm.sh`); ffmpeg (trim, Mac-side).

## Global Constraints

- **No gaps = 42 class×slot cells.** 7 classes × 6 ability slots (Q/W/E/D/F/R = Ability1–6), enumerated from `game/scripts/npc/npc_heroes_custom.txt`. Every cell shown on camera, labeled.
- **Class→hero map (authoritative):** windrunner=ASSAULT, mirana=SNIPER, drow_ranger=SHADOW, clinkz=DEMOLITIONIST, hoodwink=RANGER, medusa=TRAPPER, sniper=DEADEYE.
- **Tools-only, inert in normal play.** Every new mode is gated behind `IsInToolsMode() && Convars.GetInt(...)>0`; label overlay and camera consumer are net-table-driven and no-op when the table row is absent (mirror `cameraDirector.ts`).
- **Server cannot move the tools host camera** via `PlayerResource.SetCameraTarget` (verified VM 2026-07-09). Camera moves ONLY via the client-side `GameUI.SetCameraPositionFromLateralLookAtPosition` in a Panorama net-table consumer.
- **No gameplay regression.** Existing quality gate MUST still report `pass=94 fail=0`; all existing vitest tests keep passing.
- **Never run the game/build/tests on the Mac** except the allowed class: `npx tstl`, `npx tsc --noEmit`, `bunx vitest run`, `bun run scripts/*`, `ffmpeg` on existing files. Game recording runs on the VM; interactive `gcloud`/Steam login is operator-only.
- **Ability display names:** arrow=Arrow, spread_shot=Spread Shot, sniper_shot=Sniper Shot, spread_shot_volley=Volley, sniper_shot_deadeye=Deadeye Snipe, hook=Hook, explosive_arrow=Explosive Arrow, locate=Locate, fade=Fade, scout_bird=Scout Bird, detonate=Detonate, holy_arrow=Holy Arrow, grapple_volley=Grapple Volley.

## File Structure

- `src/vscripts/lib/showcaseLabels.ts` (**create**) — pure: `CLASS_DISPLAY`, `ABILITY_DISPLAY`, `HOTKEY_BY_SLOT`, `labelFor()`, `buildShowcasePlan()`. No engine globals. Imported by the server system and unit-tested directly.
- `src/vscripts/lib/__tests__/showcaseLabels.test.ts` (**create**) — vitest for the pure layer.
- `src/vscripts/systems/matchDirector.ts` (**modify**) — extend `FocusHero` + `pickFocus` with combat-activity; wire activity capture into `rethink`.
- `src/vscripts/systems/__tests__/matchDirector.test.ts` (**modify/create**) — activity-aware focus tests.
- `src/vscripts/systems/skillShowcase.ts` (**create**) — server driver: per-class cast loop, caster-cam + label publish, dwell, coverage log. Gated by `archer_wars_e2e_showcase`.
- `src/vscripts/systems/__tests__/skillShowcase.test.ts` (**create**) — tests the pure plan/coverage helpers exported from the system.
- `src/panorama/showcaseLabel.ts` (**create**) — client consumer: move camera + render label from the `archer_wars_showcase` net table.
- `content/panorama/layout/custom_game/hud.xml` (**modify**) — add `#ShowcaseLabel` panel + register `showcaseLabel.js` + css.
- `content/panorama/styles/custom_game/showcaseLabel.css` (**create**) — label styling (large, legible, clear screen region).
- `src/vscripts/systems/e2eBots.ts` (**modify**) — seat 7 classes + start `SkillShowcase` under the showcase convar; ensure director is engaged for match recordings.
- `scripts/vm-showcase.ps1` (**create**) — VM launch+record+pull for the showcase.
- `scripts/vm.sh` (**modify**) — add `showcase)` target.
- `scripts/parse-coverage.ts` (**modify**) — parse `[SHOWCASE]` lines → 42-cell coverage check.

---

### Task 1: Pure label + plan layer

**Files:**
- Create: `src/vscripts/lib/showcaseLabels.ts`
- Test: `src/vscripts/lib/__tests__/showcaseLabels.test.ts`

**Interfaces:**
- Consumes: nothing (pure).
- Produces:
  - `HOTKEY_BY_SLOT: readonly string[]` (`["Q","W","E","D","F","R"]`)
  - `CLASS_DISPLAY: Record<string,string>`, `ABILITY_DISPLAY: Record<string,string>`
  - `interface CastLabel { className: string; abilityName: string; hotkey: string }`
  - `labelFor(heroName: string, abilityName: string, slotIndex: number): CastLabel`
  - `interface ShowcaseKit { heroName: string; playerId: number; abilities: string[] }`
  - `interface ShowcaseStep { playerId: number; heroName: string; abilityName: string; slotIndex: number; label: CastLabel }`
  - `buildShowcasePlan(kits: readonly ShowcaseKit[]): ShowcaseStep[]` — one step per (kit, slotIndex) in kit order, slot order 0→5; skips ability names not in `ABILITY_DISPLAY` (generic_hidden fillers).

- [ ] **Step 1: Write the failing test**

```typescript
// src/vscripts/lib/__tests__/showcaseLabels.test.ts
import { describe, it, expect } from "vitest";
import {
    HOTKEY_BY_SLOT,
    CLASS_DISPLAY,
    ABILITY_DISPLAY,
    labelFor,
    buildShowcasePlan,
    type ShowcaseKit,
} from "../showcaseLabels";

// The authoritative 7×6 matrix from game/scripts/npc/npc_heroes_custom.txt.
const ROSTER: ShowcaseKit[] = [
    { heroName: "npc_dota_hero_windrunner", playerId: 0, abilities: ["archer_arrow", "archer_spread_shot", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_mirana", playerId: 1, abilities: ["archer_arrow", "archer_sniper_shot", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_drow_ranger", playerId: 2, abilities: ["archer_arrow", "archer_hook", "archer_locate", "archer_fade", "archer_scout_bird", "archer_grapple_volley"] },
    { heroName: "npc_dota_hero_clinkz", playerId: 3, abilities: ["archer_arrow", "archer_explosive_arrow", "archer_locate", "archer_fade", "archer_detonate", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_hoodwink", playerId: 4, abilities: ["archer_arrow", "archer_spread_shot_volley", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
    { heroName: "npc_dota_hero_medusa", playerId: 5, abilities: ["archer_arrow", "archer_explosive_arrow", "archer_locate", "archer_fade", "archer_detonate", "archer_grapple_volley"] },
    { heroName: "npc_dota_hero_sniper", playerId: 6, abilities: ["archer_arrow", "archer_sniper_shot_deadeye", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"] },
];

describe("labelFor", () => {
    it("labels Shadow's Hook as the W slot (Carlos's example)", () => {
        expect(labelFor("npc_dota_hero_drow_ranger", "archer_hook", 1)).toEqual({
            className: "SHADOW",
            abilityName: "Hook",
            hotkey: "W",
        });
    });

    it("labels Shadow's Grapple Volley as the R slot", () => {
        expect(labelFor("npc_dota_hero_drow_ranger", "archer_grapple_volley", 5)).toEqual({
            className: "SHADOW",
            abilityName: "Grapple Volley",
            hotkey: "R",
        });
    });

    it("maps every hotkey slot 0..5 to Q,W,E,D,F,R", () => {
        expect(HOTKEY_BY_SLOT).toEqual(["Q", "W", "E", "D", "F", "R"]);
    });

    it("falls back to raw names for an unmapped hero/ability", () => {
        expect(labelFor("npc_dota_hero_unknown", "archer_mystery", 0)).toEqual({
            className: "npc_dota_hero_unknown",
            abilityName: "archer_mystery",
            hotkey: "Q",
        });
    });
});

describe("buildShowcasePlan", () => {
    it("produces exactly 42 steps for the 7-class roster (no gaps)", () => {
        expect(buildShowcasePlan(ROSTER)).toHaveLength(42);
    });

    it("covers all 42 class×slot cells with correct labels", () => {
        const plan = buildShowcasePlan(ROSTER);
        const seen = new Set(plan.map(s => `${s.heroName}#${s.slotIndex}`));
        expect(seen.size).toBe(42);
        // spot-check Drow W + R
        const hook = plan.find(s => s.heroName === "npc_dota_hero_drow_ranger" && s.slotIndex === 1);
        expect(hook?.label).toEqual({ className: "SHADOW", abilityName: "Hook", hotkey: "W" });
        const ult = plan.find(s => s.heroName === "npc_dota_hero_drow_ranger" && s.slotIndex === 5);
        expect(ult?.label.abilityName).toBe("Grapple Volley");
    });

    it("preserves slot order 0..5 within each class", () => {
        const plan = buildShowcasePlan(ROSTER);
        const slots = plan.filter(s => s.playerId === 2).map(s => s.slotIndex);
        expect(slots).toEqual([0, 1, 2, 3, 4, 5]);
    });

    it("skips ability names not in the display map (generic_hidden fillers)", () => {
        const plan = buildShowcasePlan([
            { heroName: "npc_dota_hero_windrunner", playerId: 0, abilities: ["archer_arrow", "generic_hidden", "archer_locate"] },
        ]);
        expect(plan.map(s => s.abilityName)).toEqual(["archer_arrow", "archer_locate"]);
        expect(plan.map(s => s.slotIndex)).toEqual([0, 2]); // slot 1 (filler) skipped, index preserved
    });

    it("every class display name is present in CLASS_DISPLAY", () => {
        for (const kit of ROSTER) expect(CLASS_DISPLAY[kit.heroName]).toBeDefined();
    });

    it("every ability across the roster is present in ABILITY_DISPLAY", () => {
        const all = new Set(ROSTER.flatMap(k => k.abilities));
        for (const a of all) expect(ABILITY_DISPLAY[a]).toBeDefined();
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/lib/__tests__/showcaseLabels.test.ts`
Expected: FAIL — `Cannot find module '../showcaseLabels'`.

- [ ] **Step 3: Write the implementation**

```typescript
// src/vscripts/lib/showcaseLabels.ts
/**
 * Pure label + plan layer for the skill showcase (systems/skillShowcase.ts,
 * tools-only). Maps the LIVE ability bar (hero unit name + ability internal
 * name + slot index) to the on-screen caption a viewer reads, and enumerates
 * the full per-class cast plan. No engine globals — vitest imports this
 * directly (mirrors lib/elementalBow.ts / systems/qualityGate/effectChecks.ts).
 *
 * Labels are DERIVED from the ability bar, not a hand-kept class table, so a
 * future kit reshuffle can't silently produce a stale caption (spec FR-013):
 * the only literals are the two display-name maps + the hotkey-by-slot list.
 */

/** Dota default ability hotkeys for Ability1..Ability6 (index 0..5). */
export const HOTKEY_BY_SLOT: readonly string[] = ["Q", "W", "E", "D", "F", "R"];

/** Hero unit name -> Archer Wars class display name (see npc_heroes_custom.txt / hud.xml class cards). */
export const CLASS_DISPLAY: Record<string, string> = {
    npc_dota_hero_windrunner: "ASSAULT",
    npc_dota_hero_mirana: "SNIPER",
    npc_dota_hero_drow_ranger: "SHADOW",
    npc_dota_hero_clinkz: "DEMOLITIONIST",
    npc_dota_hero_hoodwink: "RANGER",
    npc_dota_hero_medusa: "TRAPPER",
    npc_dota_hero_sniper: "DEADEYE",
};

/** Ability internal name -> human-readable name for the caption. */
export const ABILITY_DISPLAY: Record<string, string> = {
    archer_arrow: "Arrow",
    archer_spread_shot: "Spread Shot",
    archer_sniper_shot: "Sniper Shot",
    archer_spread_shot_volley: "Volley",
    archer_sniper_shot_deadeye: "Deadeye Snipe",
    archer_hook: "Hook",
    archer_explosive_arrow: "Explosive Arrow",
    archer_locate: "Locate",
    archer_fade: "Fade",
    archer_scout_bird: "Scout Bird",
    archer_detonate: "Detonate",
    archer_holy_arrow: "Holy Arrow",
    archer_grapple_volley: "Grapple Volley",
};

export interface CastLabel {
    className: string;
    abilityName: string;
    hotkey: string;
}

export function labelFor(heroName: string, abilityName: string, slotIndex: number): CastLabel {
    return {
        className: CLASS_DISPLAY[heroName] ?? heroName,
        abilityName: ABILITY_DISPLAY[abilityName] ?? abilityName,
        hotkey: HOTKEY_BY_SLOT[slotIndex] ?? "?",
    };
}

export interface ShowcaseKit {
    heroName: string;
    playerId: number;
    abilities: string[];
}

export interface ShowcaseStep {
    playerId: number;
    heroName: string;
    abilityName: string;
    slotIndex: number;
    label: CastLabel;
}

/**
 * One step per (kit, slot) in kit order, slots 0..5 ascending. Ability names
 * absent from ABILITY_DISPLAY (generic_hidden fillers etc.) are skipped, but
 * the surviving steps keep their true slot index so the hotkey label is right.
 */
export function buildShowcasePlan(kits: readonly ShowcaseKit[]): ShowcaseStep[] {
    const steps: ShowcaseStep[] = [];
    for (const kit of kits) {
        for (let slotIndex = 0; slotIndex < kit.abilities.length; slotIndex++) {
            const abilityName = kit.abilities[slotIndex];
            if (!(abilityName in ABILITY_DISPLAY)) continue;
            steps.push({
                playerId: kit.playerId,
                heroName: kit.heroName,
                abilityName,
                slotIndex,
                label: labelFor(kit.heroName, abilityName, slotIndex),
            });
        }
    }
    return steps;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/lib/__tests__/showcaseLabels.test.ts`
Expected: PASS (7 + ... all green).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/lib/showcaseLabels.ts src/vscripts/lib/__tests__/showcaseLabels.test.ts
git commit -m "feat(showcase): pure label + 42-cell plan layer (spec 002 FR-002/005/013)"
```

---

### Task 2: Activity-aware director focus (pure)

**Files:**
- Modify: `src/vscripts/systems/matchDirector.ts` (extend `FocusHero`, `pickFocus`)
- Test: `src/vscripts/systems/__tests__/matchDirector.test.ts`

**Interfaces:**
- Consumes: existing `pickFocus(heroes, lastKill, now, clusterRadius?)`, `FocusHero { playerId, x, y }`, `LastKill { playerId, at }`.
- Produces:
  - `FocusHero` gains optional `lastCombatAt?: number` (game time of last damage dealt/taken) and `casting?: boolean`.
  - New exported const `COMBAT_ACTIVE_WINDOW_S = 5`.
  - `pickFocus` unchanged signature, new rule: after the kill-snap, restrict candidates to *active* heroes (casting, or `now - lastCombatAt <= COMBAT_ACTIVE_WINDOW_S`) when any exist; only fall back to the full roster when none is active. Within the candidate pool, the existing densest-cluster + lowest-id tiebreak is unchanged.

- [ ] **Step 1: Write the failing test** (append to existing test file; keep existing tests)

```typescript
// src/vscripts/systems/__tests__/matchDirector.test.ts  (add these cases)
import { describe, it, expect } from "vitest";
import { pickFocus, COMBAT_ACTIVE_WINDOW_S, type FocusHero } from "../matchDirector";

describe("pickFocus — combat activity", () => {
    it("prefers a lone actively-casting hero over a bigger idle cluster", () => {
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: false, lastCombatAt: 0 },     // idle
            { playerId: 1, x: 100, y: 0, casting: false, lastCombatAt: 0 },   // idle, clustered with 0
            { playerId: 2, x: 5000, y: 5000, casting: true, lastCombatAt: 0 },// lone but casting NOW
        ];
        expect(pickFocus(heroes, undefined, 100)).toBe(2);
    });

    it("prefers a hero in recent combat over one idle beyond the window", () => {
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: false, lastCombatAt: 100 },   // combat 0.5s ago
            { playerId: 1, x: 5000, y: 0, casting: false, lastCombatAt: 0 },  // idle 100.5s
        ];
        expect(pickFocus(heroes, undefined, 100.5)).toBe(0);
    });

    it("among several active heroes, still frames the densest fight", () => {
        const now = 100;
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: true, lastCombatAt: now },
            { playerId: 1, x: 200, y: 0, casting: true, lastCombatAt: now },
            { playerId: 2, x: 400, y: 0, casting: true, lastCombatAt: now },  // 2 neighbours within radius
            { playerId: 3, x: 9000, y: 9000, casting: true, lastCombatAt: now }, // lone
        ];
        expect(pickFocus(heroes, undefined, now)).toBe(1); // middle of the 3-cluster
    });

    it("falls back to the full roster when nobody is active", () => {
        const heroes: FocusHero[] = [
            { playerId: 3, x: 0, y: 0, casting: false, lastCombatAt: 0 },
            { playerId: 5, x: 100, y: 0, casting: false, lastCombatAt: 0 },
        ];
        // window elapsed for both -> old behaviour (densest, tie->lowest id)
        expect(pickFocus(heroes, undefined, 999)).toBe(3);
    });

    it("kill-snap still wins over activity within the kill window", () => {
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: true, lastCombatAt: 100 },
            { playerId: 7, x: 5000, y: 0, casting: false, lastCombatAt: 0 },  // the killer, now idle
        ];
        expect(pickFocus(heroes, { playerId: 7, at: 99 }, 100)).toBe(7);
    });

    it("exposes the active-window constant", () => {
        expect(COMBAT_ACTIVE_WINDOW_S).toBe(5);
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/systems/__tests__/matchDirector.test.ts`
Expected: FAIL — `COMBAT_ACTIVE_WINDOW_S` is not exported / new cases fail.

- [ ] **Step 3: Edit `matchDirector.ts`**

Replace the `FocusHero` interface and `pickFocus` body. New `FocusHero`:

```typescript
/** Alive bot hero, flattened to the fields pickFocus needs. */
export interface FocusHero {
    playerId: number;
    x: number;
    y: number;
    /** Game time of this hero's last damage dealt or taken (combat recency). */
    lastCombatAt?: number;
    /** True if the hero is mid-cast/channel this tick. */
    casting?: boolean;
}
```

Add the constant near `KILL_FOCUS_WINDOW_S`:

```typescript
/** A hero counts as "in the fight" if casting, or it dealt/took damage within this window. */
export const COMBAT_ACTIVE_WINDOW_S = 5;
```

Rewrite `pickFocus` (keep the kill-snap block; insert the active-pool filter before the cluster scan):

```typescript
export function pickFocus(
    heroes: readonly FocusHero[],
    lastKill: LastKill | undefined,
    now: number,
    clusterRadius: number = CLUSTER_RADIUS,
): number | undefined {
    if (heroes.length === 0) return undefined;

    if (lastKill !== undefined && now - lastKill.at <= KILL_FOCUS_WINDOW_S) {
        const killer = heroes.find(h => h.playerId === lastKill.playerId);
        if (killer !== undefined) return killer.playerId;
    }

    // Restrict to heroes actually in the fight — casting now, or damaged
    // recently. In a spread-out FFA this stops the camera parking on an idle
    // hero while combat happens elsewhere (spec FR-009). Fall back to the full
    // roster only when nobody qualifies (early game, lull between fights).
    const active = heroes.filter(
        h => h.casting === true || (h.lastCombatAt !== undefined && now - h.lastCombatAt <= COMBAT_ACTIVE_WINDOW_S),
    );
    const pool = active.length > 0 ? active : heroes;

    let bestId = pool[0].playerId;
    let bestCount = -1;
    for (const h of pool) {
        let count = 0;
        for (const other of pool) {
            if (other.playerId === h.playerId) continue;
            const dx = other.x - h.x;
            const dy = other.y - h.y;
            if (dx * dx + dy * dy <= clusterRadius * clusterRadius) count++;
        }
        if (count > bestCount || (count === bestCount && h.playerId < bestId)) {
            bestCount = count;
            bestId = h.playerId;
        }
    }
    return bestId;
}
```

Note: `focusPoint` still scans the full `heroes` list for the centroid — leave it unchanged (framing the whole local skirmish around the chosen active hero is correct).

- [ ] **Step 4: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/systems/__tests__/matchDirector.test.ts`
Expected: PASS (existing + 6 new cases).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/systems/matchDirector.ts src/vscripts/systems/__tests__/matchDirector.test.ts
git commit -m "feat(director): activity-aware pickFocus — follow the fight, not idle heroes (spec 002 FR-009/011)"
```

---

### Task 3: Feed live combat activity into the director

**Files:**
- Modify: `src/vscripts/systems/matchDirector.ts` (`MatchDirector` class: track damage, populate `aliveBotHeroFoci`)

**Interfaces:**
- Consumes: `pickFocus`/`FocusHero` from Task 2; engine `ListenToGameEvent("entity_hurt", ...)`, `hero.IsChanneling()`, `hero.GetCurrentActiveAbility()`, `GameRules.GetGameTime()`.
- Produces: no new exports — internal `lastCombatAt: Map<number, number>` and enriched `FocusHero` rows.

- [ ] **Step 1: Add the damage tracker + casting flag** (engine-facing; unit test covered indirectly by Task 2's pure `pickFocus`. This step is integration wiring — verified on the VM in Task 8.)

In `MatchDirector`, add a field and an `entity_hurt` listener; enrich `aliveBotHeroFoci`. Edit:

```typescript
export class MatchDirector {
    private started = false;
    private lastKill: LastKill | undefined;
    /** playerId -> game time of last damage dealt or taken (combat recency for pickFocus). */
    private readonly lastCombatAt = new Map<number, number>();

    public start(): void {
        if (this.started || !directorEnabled()) return;
        this.started = true;
        print("[DIRECTOR] roaming camera engaged");

        ListenToGameEvent("entity_killed", event => this.onEntityKilled(event), undefined);
        ListenToGameEvent("entity_hurt", event => this.onEntityHurt(event), undefined);
        Timers.CreateTimer(RETHINK_INTERVAL_S, () => this.rethink());
    }

    /** Stamp both attacker and victim as "in combat now" so pickFocus favours them. */
    private onEntityHurt(event: EntityHurtEvent): void {
        const now = GameRules.GetGameTime();
        const victim = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
        const attacker = EntIndexToHScript(event.entindex_attacker) as CDOTA_BaseNPC | undefined;
        for (const unit of [victim, attacker]) {
            const owner = unit?.GetPlayerOwnerID();
            if (owner !== undefined && owner !== -1) this.lastCombatAt.set(owner, now);
        }
    }
```

Then enrich the foci builder used by `rethink` (replace the module `aliveBotHeroFoci()` call with a method that adds activity). Change `rethink` to build enriched foci:

```typescript
    private rethink(): number {
        const now = GameRules.GetGameTime();
        const heroes = this.aliveBotHeroFoci(now);
        const focusId = pickFocus(heroes, this.lastKill, now);
        if (focusId !== undefined) {
            const point = focusPoint(heroes, focusId);
            if (point !== undefined) publishPoint(point.x, point.y);
        }
        return RETHINK_INTERVAL_S;
    }

    /** Alive bot heroes enriched with combat recency + casting flag for pickFocus. */
    private aliveBotHeroFoci(now: number): FocusHero[] {
        const foci: FocusHero[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue;
            const hero = heroForPlayer(playerId);
            if (hero === undefined || !hero.IsAlive()) continue;
            const pos = hero.GetAbsOrigin();
            foci.push({
                playerId: id,
                x: pos.x,
                y: pos.y,
                lastCombatAt: this.lastCombatAt.get(id),
                casting: hero.IsChanneling() || hero.GetCurrentActiveAbility() !== undefined,
            });
        }
        return foci;
    }
}
```

Delete the now-unused module-level `aliveBotHeroFoci()` function (lines ~201–214) since the method replaces it.

- [ ] **Step 2: Typecheck (no runtime test — engine globals)**

Run: `npx tsc --noEmit --project src/vscripts/tsconfig.json`
Expected: no errors. (If `EntityHurtEvent` type name differs, confirm against `node_modules/@moddota/dota-lua-types`; the event is `entity_hurt` with `entindex_killed`/`entindex_attacker` fields.)

- [ ] **Step 3: Run the full vitest suite (guard against regressions)**

Run: `bunx vitest run`
Expected: all pass (pure `pickFocus` tests still green; this task added no pure logic).

- [ ] **Step 4: Commit**

```bash
git add src/vscripts/systems/matchDirector.ts
git commit -m "feat(director): capture entity_hurt + casting to drive activity-aware focus (spec 002 FR-010)"
```

---

### Task 4: Panorama showcase-label consumer (camera + caption)

**Files:**
- Create: `src/panorama/showcaseLabel.ts`
- Create: `content/panorama/styles/custom_game/showcaseLabel.css`
- Modify: `content/panorama/layout/custom_game/hud.xml` (add panel + script + style includes)

**Interfaces:**
- Consumes: net table `archer_wars_showcase`, key `"cast"` → `{ x: number; y: number; className: string; abilityName: string; hotkey: string; t: number }` (published by Task 5).
- Produces: DOM ids `#ShowcaseLabel`, `#ShowcaseLabelClass`, `#ShowcaseLabelAbility` used by the css.

- [ ] **Step 1: Add the HUD panel** — in `hud.xml`, add inside `<Panel hittest="false" class="MainHud">` (near the other always-present panels, before `#LoadingScreen`):

```xml
        <!-- Skill showcase caption (tools-only; systems/skillShowcase.ts publishes
             the archer_wars_showcase net table). Inert in normal play: hidden
             until a "cast" row appears. hittest=false all the way down. -->
        <Panel id="ShowcaseLabel" class="ShowcaseLabel" hittest="false" visible="false">
            <Label id="ShowcaseLabelClass" class="ShowcaseLabel__Class" text="" hittest="false" />
            <Label id="ShowcaseLabelAbility" class="ShowcaseLabel__Ability" text="" hittest="false" />
        </Panel>
```

Add to `<scripts>`: `<include src="file://{resources}/scripts/custom_game/showcaseLabel.js" />`
Add to `<styles>`: `<include src="file://{resources}/styles/custom_game/showcaseLabel.css" />`

- [ ] **Step 2: Write the consumer** `src/panorama/showcaseLabel.ts` (mirror `cameraDirector.ts`)

```typescript
// Client-side skill-showcase caption + camera for the tools recording.
// systems/skillShowcase.ts publishes a per-cast row to the archer_wars_showcase
// net table (singleton key "cast"): {x,y} = the CASTER's look-at point (so the
// caster is centred, not the victim), plus the class/ability/hotkey label text.
// This moves the recording camera there and shows a large caption, so the
// recording reads as "SHADOW · Hook (W)" etc.
//
// Camera moves via GameUI.SetCameraPositionFromLateralLookAtPosition — the same
// client-side call cameraDirector.ts/cameraClamp.ts use; server SetCameraTarget
// does NOT move the tools host camera. Inert in normal play: no "cast" row ->
// panel stays hidden and the camera is never touched.
(() => {
    const TICK = 0.2;
    let lastT = -1;

    const panel = $("#ShowcaseLabel");
    const classLabel = $("#ShowcaseLabelClass") as LabelPanel;
    const abilityLabel = $("#ShowcaseLabelAbility") as LabelPanel;

    function tick(): void {
        const cast = CustomNetTables.GetTableValue("archer_wars_showcase", "cast") as
            | { x: number; y: number; className: string; abilityName: string; hotkey: string; t: number }
            | undefined;
        if (cast && cast.t !== lastT) {
            lastT = cast.t;
            GameUI.SetCameraPositionFromLateralLookAtPosition(cast.x, cast.y);
            classLabel.text = cast.className;
            abilityLabel.text = `${cast.abilityName} (${cast.hotkey})`;
            panel.visible = true;
        }
        $.Schedule(TICK, tick);
    }

    tick();
    $.Msg("Archer Wars showcaseLabel loaded");
})();
```

Note: `archer_wars_showcase` must be declared as a custom net table where net tables are registered (same place `archer_wars_director` is registered server-side — grep `CustomNetTables` / `CustomNetTables.SetTableValue("archer_wars_director"` and the net-table declaration list; add `archer_wars_showcase` alongside it in Task 5).

- [ ] **Step 3: Write the css** `content/panorama/styles/custom_game/showcaseLabel.css`

```css
/* Large, legible caption in the upper-center, clear of the scoreboard (top-right)
   and the ability bar (bottom-center). Sized for a ~1280x720 capture. */
.ShowcaseLabel {
    width: 60%;
    horizontal-align: center;
    vertical-align: top;
    margin-top: 90px;
    flow-children: down;
    background-color: gradient( linear, 0% 0%, 0% 100%, from( #000000cc ), to( #00000000 ) );
    padding: 14px 28px;
    border-radius: 8px;
}
.ShowcaseLabel__Class {
    font-size: 52px;
    font-weight: black;
    color: #ffd98a;
    text-align: center;
    horizontal-align: center;
    text-shadow: 2px 2px 6px #000000ff;
    letter-spacing: 3px;
}
.ShowcaseLabel__Ability {
    font-size: 34px;
    font-weight: bold;
    color: #ffffff;
    text-align: center;
    horizontal-align: center;
    text-shadow: 2px 2px 5px #000000ff;
}
```

- [ ] **Step 4: Build panorama to verify it compiles**

Run: `npx tsc --noEmit --project src/panorama/tsconfig.json`
Expected: no errors. (`LabelPanel`, `GameUI`, `CustomNetTables`, `$` come from `@moddota/panorama-types`, already a dep.)

- [ ] **Step 5: Commit**

```bash
git add src/panorama/showcaseLabel.ts content/panorama/styles/custom_game/showcaseLabel.css content/panorama/layout/custom_game/hud.xml
git commit -m "feat(showcase): panorama caption + camera consumer for archer_wars_showcase (spec 002 FR-002/003)"
```

---

### Task 5: Server showcase driver

**Files:**
- Create: `src/vscripts/systems/skillShowcase.ts`
- Test: `src/vscripts/systems/__tests__/skillShowcase.test.ts`
- Modify: `src/vscripts/systems/skillsExercise.ts` (export `ABILITY_KIND` + `CastKind` for reuse — DRY)

**Interfaces:**
- Consumes: `buildShowcasePlan`, `ShowcaseStep`, `ShowcaseKit` (Task 1); `ABILITY_KIND`, `CastKind` (from skillsExercise); `heroForPlayer`; engine globals.
- Produces:
  - `class SkillShowcase { constructor(roster: PlayerID[]); start(): void }`
  - exported pure helper `showcaseCoverageLine(shown: number, total: number): string` (`"[SHOWCASE] COVERAGE shown=41/42"`) — unit-tested.
  - net table `archer_wars_showcase` (key `"cast"`).
  - convar gate `archer_wars_e2e_showcase`.
  - Camera offset const so the caster sits center-frame.

- [ ] **Step 1: Export the cast-kind map from skillsExercise** — change in `src/vscripts/systems/skillsExercise.ts`:

```typescript
// was: type CastKind = ...   const ABILITY_KIND: Record<string, CastKind> = {
export type CastKind = "no_target" | "point" | "unit";
export const ABILITY_KIND: Record<string, CastKind> = {
```

(No behavior change — access-modifier only. Existing internal uses keep working.)

- [ ] **Step 2: Write the failing test**

```typescript
// src/vscripts/systems/__tests__/skillShowcase.test.ts
import { describe, it, expect } from "vitest";
import { showcaseCoverageLine } from "../skillShowcase";

describe("showcaseCoverageLine", () => {
    it("formats a full-coverage line", () => {
        expect(showcaseCoverageLine(42, 42)).toBe("[SHOWCASE] COVERAGE shown=42/42");
    });
    it("formats a partial-coverage line", () => {
        expect(showcaseCoverageLine(40, 42)).toBe("[SHOWCASE] COVERAGE shown=40/42");
    });
});
```

- [ ] **Step 3: Run test to verify it fails**

Run: `bunx vitest run src/vscripts/systems/__tests__/skillShowcase.test.ts`
Expected: FAIL — `Cannot find module '../skillShowcase'`.

- [ ] **Step 4: Write `skillShowcase.ts`**

```typescript
import { heroForPlayer } from "../lib/heroResolve";
import { ABILITY_KIND, type CastKind } from "./skillsExercise";
import {
    buildShowcasePlan,
    type ShowcaseKit,
    type ShowcaseStep,
} from "../lib/showcaseLabels";

/**
 * Skill showcase (`archer_wars_e2e_showcase 1`, tools-only): walks each seated
 * class through EVERY ability in its bar, one cast at a time, framing the
 * camera on the CASTER and publishing a large class/ability/hotkey caption so a
 * screen-capture reads as a watchable, labelled per-class demo — the artifact
 * the 2026-07-10 review asked for (the quality gate proves effects in LOGS;
 * this proves them ON CAMERA).
 *
 * Camera + caption are published to the `archer_wars_showcase` net table and
 * acted on by src/panorama/showcaseLabel.ts (server SetCameraTarget can't move
 * the tools host camera — verified VM 2026-07-09, same lesson as matchDirector).
 * The look-at point is the CASTER's position, so the caster is centre-frame and
 * the victim (teleported to the side) reacts on the edge — the reverse of the
 * old qgate demo framing the reviewer rejected.
 *
 * Inert in normal play: start() no-ops unless tools mode + the convar are set.
 */

/** How long each cast is held on camera so the label reads + the effect settles. */
const SHOWCASE_DWELL_S = 2.4;
/** Delay after issuing a cast before the next one (windup + travel). */
const CAST_LEAD_S = 0.6;
/** Victim is parked this far along +x from the caster; camera looks at the caster. */
const DUEL_OFFSET = 450;
const SHOWCASE_NET_TABLE = "archer_wars_showcase";

/** Coverage summary the VM parser greps for. Pure — unit-tested. */
export function showcaseCoverageLine(shown: number, total: number): string {
    return `[SHOWCASE] COVERAGE shown=${shown}/${total}`;
}

export class SkillShowcase {
    private steps: ShowcaseStep[] = [];
    private shown = 0;
    private total = 0;

    constructor(private readonly roster: PlayerID[]) {}

    private showcaseEnabled(): boolean {
        return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0;
    }

    public start(): void {
        if (!this.showcaseEnabled()) return;
        const kits = this.buildKits();
        this.steps = buildShowcasePlan(kits);
        this.total = this.steps.length;
        print(`[SHOWCASE] begin — ${this.total} class×slot casts across ${kits.length} class(es)`);
        Timers.CreateTimer(CAST_LEAD_S, () => this.tick());
    }

    /** Live ability bar per seated bot (mirrors SkillsExercise/QualityGate buildKits). */
    private buildKits(): ShowcaseKit[] {
        const kits: ShowcaseKit[] = [];
        for (const playerId of this.roster) {
            const hero = heroForPlayer(playerId);
            if (!hero || hero.IsNull()) continue;
            const abilities: string[] = [];
            for (let slot = 0; slot < 6; slot++) {
                const ability = hero.GetAbilityByIndex(slot);
                abilities.push(ability && !ability.IsNull() ? ability.GetAbilityName() : "generic_hidden");
            }
            kits.push({ heroName: hero.GetUnitName(), playerId, abilities });
        }
        return kits;
    }

    /** One cast per dwell: frame caster, publish label, cast at a live victim, advance. */
    private tick(): number | undefined {
        const step = this.steps.shift();
        if (!step) {
            print(showcaseCoverageLine(this.shown, this.total));
            print("[SHOWCASE] done");
            return undefined;
        }
        this.perform(step);
        return SHOWCASE_DWELL_S;
    }

    private perform(step: ShowcaseStep): void {
        const hero = heroForPlayer(step.playerId);
        if (!hero || hero.IsNull()) {
            print(`[SHOWCASE] SKIP ${step.label.className} ${step.abilityName}: no hero`);
            return;
        }
        // Keep the demonstrator alive+charged so every cast is legal.
        hero.SetHealth(hero.GetMaxHealth());
        hero.GiveMana(1000);
        const ability = hero.FindAbilityByName(step.abilityName);
        if (!ability || ability.IsNull()) {
            print(`[SHOWCASE] SKIP ${step.label.className} ${step.abilityName}: no ability handle`);
            return;
        }
        if (ability.GetLevel() < 1) ability.SetLevel(1);

        const kind: CastKind = ABILITY_KIND[step.abilityName] ?? "no_target";
        const victim = this.liveVictim(step.playerId);
        if (kind !== "no_target" && victim) {
            // Park a healthy victim beside the caster so the effect always lands
            // and is visible on camera (spec FR-004).
            victim.SetHealth(victim.GetMaxHealth());
            const c = hero.GetAbsOrigin();
            FindClearSpaceForUnit(victim, GetGroundPosition(Vector(c.x + DUEL_OFFSET, c.y, c.z), victim), true);
        }

        // Camera on the CASTER + publish the caption BEFORE the cast so the label
        // is already up when the animation plays.
        const c = hero.GetAbsOrigin();
        this.publish(c.x, c.y, step);

        if (kind === "no_target") {
            hero.CastAbilityNoTarget(ability, step.playerId);
        } else if (kind === "unit" && victim) {
            hero.CastAbilityOnTarget(victim, ability, step.playerId);
        } else {
            const at = victim ? victim.GetAbsOrigin() : (hero.GetAbsOrigin() + RandomVector(400)) as Vector;
            hero.CastAbilityOnPosition(at, ability, step.playerId);
        }
        this.shown++;
        print(`[SHOWCASE] SHOWN ${hero.GetUnitName()} slot${step.slotIndex} ${step.abilityName} (${step.label.className} · ${step.label.abilityName} ${step.label.hotkey})`);
    }

    private publish(x: number, y: number, step: ShowcaseStep): void {
        CustomNetTables.SetTableValue(SHOWCASE_NET_TABLE, "cast", {
            x,
            y,
            className: step.label.className,
            abilityName: step.label.abilityName,
            hotkey: step.label.hotkey,
            t: GameRules.GetGameTime(),
        });
    }

    private liveVictim(selfId: PlayerID): CDOTA_BaseNPC_Hero | undefined {
        for (const playerId of this.roster) {
            if (playerId === selfId) continue;
            const hero = heroForPlayer(playerId);
            if (hero && !hero.IsNull()) return hero;
        }
        return undefined;
    }
}
```

- [ ] **Step 5: Run test to verify it passes**

Run: `bunx vitest run src/vscripts/systems/__tests__/skillShowcase.test.ts`
Expected: PASS.

- [ ] **Step 6: Typecheck vscripts**

Run: `npx tsc --noEmit --project src/vscripts/tsconfig.json`
Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add src/vscripts/systems/skillShowcase.ts src/vscripts/systems/__tests__/skillShowcase.test.ts src/vscripts/systems/skillsExercise.ts
git commit -m "feat(showcase): server driver — caster-cam + per-cast caption + 42-cell coverage (spec 002 FR-001/004/006/007)"
```

---

### Task 6: Seat all 7 classes + wire the showcase into e2eBots

**Files:**
- Modify: `src/vscripts/systems/e2eBots.ts`

**Interfaces:**
- Consumes: `SkillShowcase` (Task 5); existing `classSelect.lockClassForBot` (e2e class lock); existing bot-seating path.
- Produces: under `archer_wars_e2e_showcase`, seats exactly 7 fake-client bots, locks one to each of the 7 heroes (windrunner, mirana, drow_ranger, clinkz, hoodwink, medusa, sniper), then calls `new SkillShowcase(roster).start()`.

- [ ] **Step 1: Read the current e2e seating path** to match its pattern.

Run: `grep -nE 'e2e|convar|Convars|driveWithEngine|lockClass|SkillsExercise|QualityGate|MatchDirector|roster|addBot' src/vscripts/systems/e2eBots.ts`
Expected: shows where `SkillsExercise`/`QualityGate` are constructed and how the roster is built — mirror it.

- [ ] **Step 2: Add the showcase branch.** In the e2e entry that inspects convars (where `archer_wars_e2e_skills` / `archer_wars_e2e_quality` are handled), add a sibling branch. Insert:

```typescript
// Skill showcase: one bot per class, each locked to a distinct hero, then
// SkillShowcase walks every ability of every class on camera. Needs the full
// 7-hero roster so all 42 class×slot cells exist to show.
const SHOWCASE_HEROES = [
    "npc_dota_hero_windrunner",
    "npc_dota_hero_mirana",
    "npc_dota_hero_drow_ranger",
    "npc_dota_hero_clinkz",
    "npc_dota_hero_hoodwink",
    "npc_dota_hero_medusa",
    "npc_dota_hero_sniper",
] as const;

if (IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0) {
    const roster: PlayerID[] = [];
    for (let i = 0; i < SHOWCASE_HEROES.length; i++) {
        const playerId = /* existing addBot/seat call returning the fake-client PlayerID */ seatShowcaseBot(i);
        if (playerId === undefined) continue;
        classSelect.lockClassForBot(playerId, SHOWCASE_HEROES[i]);
        roster.push(playerId);
    }
    // Give the class lock + hero (re)spawn a beat before enumerating live kits.
    Timers.CreateTimer(3.0, () => {
        new SkillShowcase(roster).start();
        return undefined;
    });
    return; // showcase run owns the match; don't also start the normal bot fight
}
```

Replace `seatShowcaseBot(i)` / `classSelect` with the file's actual seating helper and ClassSelect instance discovered in Step 1. If the file seats bots via a count + difficulty config (as the match path does), reuse that helper to create 7 fake clients, then lock heroes. Keep the exact spawn/lock ordering the `archer_wars_e2e_skills` branch already uses (it also locks classes per bot).

- [ ] **Step 3: Ensure the match director is engaged for the match recording.** Confirm `new MatchDirector().start()` is already wired unconditionally (it self-gates on the convar). If the match-recording launch (Task 7) sets `archer_wars_e2e_director 1`, no code change is needed here beyond confirming the `.start()` call exists. Verify:

Run: `grep -n "MatchDirector" src/vscripts/systems/e2eBots.ts src/vscripts/GameMode.ts`
Expected: a `new MatchDirector().start()` call exists in the e2e/boot path. If absent, add it next to where the roaming match runs.

- [ ] **Step 4: Typecheck**

Run: `npx tsc --noEmit --project src/vscripts/tsconfig.json`
Expected: no errors.

- [ ] **Step 5: Run full suite (no regressions)**

Run: `bunx vitest run`
Expected: all pass.

- [ ] **Step 6: Commit**

```bash
git add src/vscripts/systems/e2eBots.ts
git commit -m "feat(showcase): seat 7 classes + start SkillShowcase; confirm director engaged (spec 002 FR-005)"
```

---

### Task 7: VM harness — showcase target, coverage parser, trim

**Files:**
- Create: `scripts/vm-showcase.ps1`
- Modify: `scripts/vm.sh` (add `showcase)` target)
- Modify: `scripts/parse-coverage.ts` (parse `[SHOWCASE]` lines)

**Interfaces:**
- Consumes: existing `vm-match.ps1` / `vm-smoke-skills.ps1` pattern (launch convars, ffmpeg record, poll for a done marker, scp artifacts); `scripts/vm.sh` staging helpers.
- Produces: `bash scripts/vm.sh showcase` → records to `artifacts/showcase/<ts>/` (`console.log`, `aw-showcase.mp4`); parser reports `shown=N/42`.

- [ ] **Step 1: Author `vm-showcase.ps1`** mirroring `vm-match.ps1` but launching the showcase: convars `+archer_wars_e2e_showcase 1 +archer_wars_e2e_director 0` (director off — the showcase drives its own camera), record ~7 min (42 casts × ~3s + boot), poll console.log for `"[SHOWCASE] done"`, then let ffmpeg self-finalize. Copy the exact launch-arg construction and the `-t`-bounded ffmpeg block from `vm-match.ps1`; only the convars, the poll marker (`[SHOWCASE] done`), and output name (`aw-showcase.mp4`) differ.

- [ ] **Step 2: Add the `showcase)` target to `scripts/vm.sh`** next to `skills)`:

```bash
  showcase)
    stage vm-showcase.ps1
    run_ps vm-showcase.ps1
    poll_done "[SHOWCASE] done"
    OUTDIR="artifacts/showcase/$(ts)"
    pull "C:\\aw\\console.log" "$OUTDIR/console.log"
    pull "C:\\aw\\aw-showcase.mp4" "$OUTDIR/aw-showcase.mp4"
    echo "showcase artifacts -> $OUTDIR"
    ;;
```

Match the exact helper names (`stage`, `run_ps`, `poll_done`, `pull`, `ts`) used by the existing `skills)`/`match)` targets — read `scripts/vm.sh` first and copy them verbatim.

- [ ] **Step 3: Extend `parse-coverage.ts`** to recognize showcase lines. Add a parser for `[SHOWCASE] SHOWN <hero> slot<N> <ability> (...)` counting distinct `hero#slot`, and read the `[SHOWCASE] COVERAGE shown=N/42` line. Add near the existing `parseSkillsPassLine`:

```typescript
/** Parses "[SHOWCASE] SHOWN npc_dota_hero_x slot1 archer_hook (...)" -> a hero#slot key. */
export function parseShowcaseShownLine(line: string): string | undefined {
    if (!line.includes("[SHOWCASE] SHOWN ")) return undefined;
    const rest = line.split("[SHOWCASE] SHOWN ")[1] ?? "";
    const parts = rest.split(" ");
    const hero = parts[0];
    const slot = parts[1]; // "slotN"
    if (!hero || !slot) return undefined;
    return `${hero}#${slot}`;
}
```

Then, in the coverage report, print the distinct-cell count and assert it equals 42 (log a clear PASS/FAIL line so the run can be judged without watching).

- [ ] **Step 4: Verify the parser change with a fixture test.** If `scripts/` has a test harness (`bunx vitest run scripts` or a `__tests__` dir), add a small test feeding two `SHOWN` lines and asserting the distinct-cell count. Otherwise verify with a one-off:

Run: `bun run -e "import('./scripts/parse-coverage.ts').then(m=>console.log(m.parseShowcaseShownLine('[SHOWCASE] SHOWN npc_dota_hero_drow_ranger slot1 archer_hook (SHADOW · Hook W)')))"`
Expected: prints `npc_dota_hero_drow_ranger#slot1`.

- [ ] **Step 5: Commit**

```bash
git add scripts/vm-showcase.ps1 scripts/vm.sh scripts/parse-coverage.ts
git commit -m "feat(showcase): vm.sh showcase target + coverage parser (spec 002 SC-002)"
```

---

### Task 8: Record on the VM, verify, trim, deliver

**Files:**
- Create: `specs/002-skill-showcase-recording/review.md`, `specs/002-skill-showcase-recording/coverage.md`
- Deliverables: `~/Desktop/archer_Wars/skill-showcase-labeled.mp4`, `~/Desktop/archer_Wars/match-director-fixed.mp4`

**Interfaces:**
- Consumes: everything above; the GCP VM via `scripts/vm.sh`; ffmpeg (Mac-side trim).

- [ ] **Step 1: Full Mac gate before any VM time.**

Run: `bunx vitest run && npx tstl --project src/vscripts/tsconfig.json && npx tsc --noEmit --project src/panorama/tsconfig.json`
Expected: vitest all-green; tstl rc 0; panorama tsc rc 0.

- [ ] **Step 2: Record the showcase on the VM** (operator confirms gcloud session is live).

Run: `REF=002-skill-showcase-recording bash scripts/vm.sh showcase`
Expected: `artifacts/showcase/<ts>/console.log` + `aw-showcase.mp4`.

- [ ] **Step 3: Verify coverage from the log (SC-002).**

Run: `bun run scripts/parse-coverage.ts artifacts/showcase/<ts>/console.log`
Expected: `shown=42/42`, distinct cells = 42, coverage PASS. If < 42, read which `hero#slot` is missing, fix the cause (kit/lock/skip), re-record.

- [ ] **Step 4: Frame-verify the video (SC-001/003/004).** Extract frames at several cast timestamps and confirm: caster centre-frame, legible label matching the cast, visible effect on the victim.

Run:
```bash
T=~/.claude/jobs/$CLAUDE_JOB_ID/tmp   # or any scratch dir
for ts in 60 120 180 240 300; do ffmpeg -v error -ss $ts -i artifacts/showcase/<ts>/aw-showcase.mp4 -frames:v 1 "$T/sc_$ts.png" -y; done
```
Then Read each `sc_*.png`. Expected: e.g. one frame shows "SHADOW / Hook (W)" with the Drow-Ranger caster centred and an enemy being pulled.

- [ ] **Step 5: Record a director-fixed match** to prove US2.

Run: `REF=002-skill-showcase-recording bash scripts/vm.sh match`  (match path launches with `archer_wars_e2e_director 1`)
Expected: `artifacts/match/<ts>/aw-match.mp4`. Frame-sample 10 points; confirm ≥80% show an actively-fighting hero (SC-006) and at least one on-screen kill + one item buy (SC-007).

- [ ] **Step 6: Trim deliverables** (Mac-side ffmpeg).

Run:
```bash
# Trim showcase to its labelled cast window (strip loading head/tail); target <=6 min.
ffmpeg -v error -ss <first-cast-video-time> -to <last-cast-video-time> -i artifacts/showcase/<ts>/aw-showcase.mp4 -c copy ~/Desktop/archer_Wars/skill-showcase-labeled.mp4
# Trim match to a lively 2-3 min highlight window.
ffmpeg -v error -ss <window-start> -to <window-end> -i artifacts/match/<ts>/aw-match.mp4 -c copy ~/Desktop/archer_Wars/match-director-fixed.mp4
```
Expected: both files play, showcase ≤ 6 min showing all 42 labelled casts.

- [ ] **Step 7: Confirm no gameplay regression (SC-008).** Re-run the quality gate on the VM.

Run: `REF=002-skill-showcase-recording bash scripts/vm.sh qgate`
Expected: `QGATE RESULT: pass=94 fail=0`.

- [ ] **Step 8: Write the review + coverage docs, commit, open PR.**

Write `specs/002-skill-showcase-recording/review.md` (SC-by-SC verdicts with evidence: `shown=42/42`, frame paths, qgate pass=94/0, match sample %) and `coverage.md` (the 42-cell table with a ✓ per cell + the video timestamp it appears at).

```bash
git add specs/002-skill-showcase-recording/review.md specs/002-skill-showcase-recording/coverage.md
git commit -m "docs(showcase): review + 42-cell coverage ledger (spec 002)"
git push -u origin 002-skill-showcase-recording
gh pr create --title "feat(archer): labeled per-class skill showcase + fixed match director camera (spec 002)" --body "<summary + SC verdicts + clip names>"
```

Then stop VM, confirm terminated, and report to Carlos with the two Desktop clips.

---

## Self-Review

**1. Spec coverage:**
- FR-001 showcase mode → Task 5. FR-002 label per cast → Task 1 (text) + 4 (render) + 5 (publish). FR-003 caster-framed → Task 5 (publish caster origin) + 4 (move camera). FR-004 live target → Task 5 `liveVictim`+heal+reposition. FR-005 all 42 → Task 1 plan + Task 6 seat-7 + Task 8 verify. FR-006 dwell → Task 5 `SHOWCASE_DWELL_S`. FR-007 coverage record → Task 5 `[SHOWCASE] SHOWN`/`COVERAGE` + Task 7 parser. FR-008 trimmed clip → Task 8. FR-009/010 director activity → Task 2 + 3. FR-011 pure director fn → Task 2. FR-012 inert in normal play → convar gates (Tasks 4/5/6) . FR-013 label derived from bar → Task 1. FR-014 unit tests + qgate unchanged → Tasks 1/2/5 tests + Task 8 Step 7. All FRs mapped.
- SC-001..005 showcase → Task 8 Steps 3/4/6. SC-006/007 match → Task 8 Step 5. SC-008 no regression → Task 8 Steps 1/7.
- US1 → Tasks 1,4,5,6,8. US2 → Tasks 2,3,8. No gaps.

**2. Placeholder scan:** One deliberate integration placeholder in Task 6 Step 2 (`seatShowcaseBot(i)` / `classSelect`) — flagged explicitly with instructions to bind to the real helper found in Step 1, because the exact seating helper name isn't known until that file is read. Every other code step is complete and runnable. VM trim timestamps in Task 8 are `<...>` because they depend on the recording, which is correct (they're read off the coverage log/frames at run time).

**3. Type consistency:** `ShowcaseStep`/`ShowcaseKit`/`CastLabel` identical across Tasks 1/5. `FocusHero` extension (Task 2) matches its use in Task 3. Net table `archer_wars_showcase` key `"cast"` payload identical in Task 4 (consumer) and Task 5 (publisher): `{x,y,className,abilityName,hotkey,t}`. `ABILITY_KIND`/`CastKind` exported in Task 5 Step 1 before use. `showcaseCoverageLine` signature identical in test + impl. Consistent.
