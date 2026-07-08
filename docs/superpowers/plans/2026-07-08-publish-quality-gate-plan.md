# Publish Quality Gate — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One-command VM certification — every class's every ability effect-verified, every shop item bought through the real shop and effect-verified, full bot match, screen-recorded, single PASS/FAIL report — as the publish gate.

**Architecture:** New tools-only `qualityGate` harness layered on the existing `SkillsExercise` cadence and `e2eBots` seating; effect assertions live in a registry keyed by ability/item name; a new VM runner script records, parses verdicts, and exits non-zero on FAIL. Spec: `docs/superpowers/specs/2026-07-08-publish-quality-gate-design.md`.

**Tech Stack:** TypeScriptToLua (`src/vscripts`), vitest (`bunx vitest run` from repo root — allowed local class), PowerShell VM runner + scheduled task (pattern: `scripts/vm-smoke-skills.ps1`), `scripts/vm.sh` Mac wrapper, ffmpeg gdigrab.

## Global Constraints

- Tools/convar-gated only: harness must be inert unless `IsInToolsMode()` AND `archer_wars_e2e_quality 1`. Zero retail behavior change.
- NEVER run Dota locally on the Mac; all game execution on the VM (Carlos rule). Allowed local: `npx tstl --project src/vscripts/tsconfig.json`, `bunx vitest run`.
- TS not Lua: `Math.floor` not `math.floor`; `ParticleID | undefined` not `-1` sentinels.
- VM smoke scripts run in session 1 via scheduled task (Interactive principal), never over SSH.
- Item source of truth: `src/vscripts/lib/itemCatalog.ts` (19 entries). Coverage enforcement: catalog item without an assertion entry = FAIL.
- Every `[QGATE]` output line greppable: `[QGATE] PASS|FAIL|MARK|SUMMARY ...`.
- Do not modify `SkillsExercise` behavior for existing smokes — the quality gate wraps/extends, `vm-smoke-skills.ps1` keeps working unchanged.

---

### Task 1: Effect-check registry (pure logic + engine thunks)

**Files:**
- Create: `src/vscripts/systems/qualityGate/effectChecks.ts`
- Test: `src/vscripts/systems/qualityGate/__tests__/effectChecks.test.ts`

**Interfaces:**
- Produces: `interface CheckCtx { caster: CDOTA_BaseNPC_Hero; victim: CDOTA_BaseNPC_Hero | undefined; itemOrAbility: CDOTABaseAbility | undefined; }`
- Produces: `interface Snapshot { victimHp?: number; victimPos?: Vector; casterHp?: number; casterMana?: number; casterSpeed?: number; }`
- Produces: `interface EffectCheck { snapshot(ctx: CheckCtx): Snapshot; assert(ctx: CheckCtx, snap: Snapshot): string | undefined; /* undefined = pass, string = fail reason */ tier: "effect" | "cast-only"; }`
- Produces: `ABILITY_CHECKS: Record<string, EffectCheck>`, `attemptCapForProcChance(procChancePct: number): number` (pure, unit-tested).

- [ ] **Step 1: Write failing unit tests for the pure parts**

```ts
// src/vscripts/systems/qualityGate/__tests__/effectChecks.test.ts
import { describe, expect, it } from "vitest";
import { attemptCapForProcChance, displacementTowardPasses } from "../effectChecks";

describe("attemptCapForProcChance", () => {
    it("needs 1 attempt at 100%", () => expect(attemptCapForProcChance(100)).toBe(1));
    it("caps 25% at <0.1% false-fail (24 attempts)", () => expect(attemptCapForProcChance(25)).toBe(24));
    it("caps 15% within [30, 60]", () => {
        const cap = attemptCapForProcChance(15);
        expect(cap).toBeGreaterThanOrEqual(30);
        expect(cap).toBeLessThanOrEqual(60);
    });
    it("guards degenerate 0% with hard cap 60", () => expect(attemptCapForProcChance(0)).toBe(60));
});

describe("displacementTowardPasses", () => {
    it("passes when victim moved >=250u toward caster", () => {
        expect(displacementTowardPasses({ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 600, y: 0 }, 250)).toBe(true);
    });
    it("fails when victim barely moved", () => {
        expect(displacementTowardPasses({ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 950, y: 0 }, 250)).toBe(false);
    });
});
```

- [ ] **Step 2: Run to verify fail** — `bunx vitest run src/vscripts/systems/qualityGate` → FAIL (module missing).

- [ ] **Step 3: Implement `effectChecks.ts`**

Pure helpers (top of file, no engine calls so vitest can import them — mirror the `arenaManifest.ts` pattern of pure functions in an engine module):

```ts
/** attempts n such that (1 - p)^n < 0.001, hard-capped at 60. */
export function attemptCapForProcChance(procChancePct: number): number {
    if (procChancePct >= 100) return 1;
    if (procChancePct <= 0) return 60;
    const p = procChancePct / 100;
    const n = Math.ceil(Math.log(0.001) / Math.log(1 - p));
    return Math.min(n, 60);
}

export interface XY { x: number; y: number; }
/** Did victim close >= minGain units of its distance to the caster? */
export function displacementTowardPasses(caster: XY, victimBefore: XY, victimAfter: XY, minGain: number): boolean {
    const d = (a: XY, b: XY) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
    return d(caster, victimBefore) - d(caster, victimAfter) >= minGain;
}
```

Engine-facing registry (same file, below the pure helpers):

```ts
export interface CheckCtx {
    caster: CDOTA_BaseNPC_Hero;
    victim: CDOTA_BaseNPC_Hero | undefined;
    itemOrAbility: CDOTABaseAbility | undefined;
}
export interface Snapshot {
    victimHp?: number;
    victimX?: number; victimY?: number;
    casterX?: number; casterY?: number;
    casterHp?: number;
    casterMana?: number;
    casterSpeed?: number;
}
export interface EffectCheck {
    tier: "effect" | "cast-only";
    snapshot(ctx: CheckCtx): Snapshot;
    assert(ctx: CheckCtx, snap: Snapshot): string | undefined;
}

const snapVictim = (ctx: CheckCtx): Snapshot => {
    const s: Snapshot = {};
    if (ctx.victim) {
        s.victimHp = ctx.victim.GetHealth();
        const p = ctx.victim.GetAbsOrigin();
        s.victimX = p.x; s.victimY = p.y;
        const c = ctx.caster.GetAbsOrigin();
        s.casterX = c.x; s.casterY = c.y;
    }
    return s;
};

const damageCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimHp === undefined) return "no victim";
        return ctx.victim.GetHealth() < snap.victimHp ? undefined : "victim HP did not drop";
    },
};

const grappleCheck: EffectCheck = {
    tier: "effect",
    snapshot: snapVictim,
    assert: (ctx, snap) => {
        if (!ctx.victim || snap.victimX === undefined) return "no victim";
        const after = ctx.victim.GetAbsOrigin();
        const moved = displacementTowardPasses(
            { x: snap.casterX!, y: snap.casterY! },
            { x: snap.victimX, y: snap.victimY! },
            { x: after.x, y: after.y },
            250,
        );
        const pulled = ctx.victim.HasModifier("modifier_grapple_pull") || ctx.victim.HasModifier("modifier_grapple_stun");
        if (moved || pulled) return undefined;
        return `no pull: moved<250u, no pull/stun modifier (victim at ${Math.floor(after.x)},${Math.floor(after.y)})`;
    },
};

const casterModifierCheck = (modifier: string): EffectCheck => ({
    tier: "effect",
    snapshot: () => ({}),
    assert: ctx => (ctx.caster.HasModifier(modifier) ? undefined : `caster missing ${modifier}`),
});

const castOnly: EffectCheck = { tier: "cast-only", snapshot: () => ({}), assert: () => undefined };

const scoutBirdCheck: EffectCheck = {
    tier: "effect",
    snapshot: () => ({}),
    assert: ctx => {
        const units = Entities.FindAllByName("npc_archer_scout_bird") as CDOTA_BaseNPC[];
        for (const u of units) {
            if (!u.IsNull() && u.IsAlive() && u.GetOwner() === ctx.caster) return undefined;
        }
        return "no live scout bird owned by caster";
    },
};

export const ABILITY_CHECKS: Record<string, EffectCheck> = {
    archer_arrow: damageCheck,
    archer_spread_shot: damageCheck,
    archer_sniper_shot: damageCheck,
    archer_spread_shot_volley: damageCheck,
    archer_sniper_shot_deadeye: damageCheck,
    archer_explosive_arrow: damageCheck,
    archer_holy_arrow: damageCheck,
    archer_detonate: damageCheck,
    archer_hook: grappleCheck,
    archer_grapple_volley: grappleCheck,
    archer_fade: casterModifierCheck("modifier_archer_fade"),
    archer_scout_bird: scoutBirdCheck,
    archer_locate: castOnly,
};
```

NOTE for implementer: `modifier_archer_fade`'s exact name — verify in `src/vscripts/abilities/archer_fade.ts` before hardcoding; adjust the registry string to whatever the ability actually applies. Same for the scout bird unit name (check `archer_scout_bird.ts`). Grapple verify timing: hook projectile flies ~0.35s at the 400u teleport-in distance, pull covers 400u in ~0.33s at PULL_SPEED 1200 — so at the default VERIFY_DELAY 0.6s the victim is mid-pull or arrived; both branches (moved / has-modifier) cover it.

- [ ] **Step 4: Run tests** — `bunx vitest run src/vscripts/systems/qualityGate` → PASS. Also `npx tstl --project src/vscripts/tsconfig.json` → exit 0.
- [ ] **Step 5: Commit** — `git add src/vscripts/systems/qualityGate && git commit -m "feat(qgate): effect-check registry with pure assertion helpers"`

---

### Task 2: Item check registry (buy + effect definitions for all 19 catalog items)

**Files:**
- Create: `src/vscripts/systems/qualityGate/itemChecks.ts`
- Test: `src/vscripts/systems/qualityGate/__tests__/itemChecks.test.ts`

**Interfaces:**
- Consumes: `EffectCheck`, `attemptCapForProcChance` from Task 1; `SHOP_ITEMS` from `lib/itemCatalog`.
- Produces: `interface ItemCheck { kind: "active" | "proc" | "stat" | "counter" | "sampled"; check: EffectCheck; /* proc/counter/sampled: */ procModifier?: string; attemptsFrom?: "proc_chance" | number; }` and `ITEM_CHECKS: Record<string, ItemCheck>`.
- Produces: `missingCoverage(): string[]` — catalog names with no entry (gate FAILs each).

- [ ] **Step 1: Failing test — full catalog coverage**

```ts
import { describe, expect, it } from "vitest";
import { SHOP_ITEMS } from "../../../lib/itemCatalog";
import { ITEM_CHECKS, missingCoverage } from "../itemChecks";

describe("item check coverage", () => {
    it("covers every catalog item", () => expect(missingCoverage()).toEqual([]));
    it("elemental bows declare a proc modifier", () => {
        expect(ITEM_CHECKS["item_jotnar_warbow"].procModifier).toBe("modifier_frost_arrow");
        expect(ITEM_CHECKS["item_phoenix_shortbow"].procModifier).toBe("modifier_burning_arrow");
        expect(ITEM_CHECKS["item_raiju_longbow"].procModifier).toBe("modifier_lightning_arrow");
    });
    it("every catalog name in ITEM_CHECKS is a real catalog item (no typos)", () => {
        const names = new Set(SHOP_ITEMS.map(i => i.internalName));
        for (const k of Object.keys(ITEM_CHECKS)) expect(names.has(k), k).toBe(true);
    });
});
```

- [ ] **Step 2: Run to verify fail** → module missing.
- [ ] **Step 3: Implement `itemChecks.ts`** — one entry per catalog item:

| item | kind | assertion |
|---|---|---|
| item_archer_ward | active | after cast: `Entities.FindAllByName` ward unit exists (verify unit name in `item_archer_ward.ts`) |
| item_swap_gem | active | caster/victim positions exchanged (snapshot both, assert caster within 300u of victim's old pos) |
| item_sacrificial_gem | active | caster HP dropped AND armor/shield modifier present (verify modifier name in `item_sacrificial_gem.ts`) |
| item_burst_gem | active | caster `GetIdealSpeed()` > snapshot |
| item_pull_gem | active | grappleCheck (reuses Task 1) |
| item_vision_gem | active | cast-only tier |
| item_reinforced_bow | stat | fire 1 arrow: victim HP drop > base arrow damage alone (snapshot: victim HP; assert drop ≥ base + `bonus_damage` × 0.9) |
| item_lifesteal_mask | sampled | damage caster to 50%, fire 3 arrows, assert caster HP rose |
| item_marksmans_luck (+_2/_3 via upgrades) | sampled | fire `attemptCapForProcChance(crit_chance)` arrows, assert ≥1 hit > base×(multiplier×0.9) using entity_hurt listener |
| item_dual_arrows | counter | fire `hits_needed` arrows, assert `hits_needed+1`-th damage instance within same verify window |
| item_mana_siphon | sampled | victim mana snapshot, fire cap arrows, assert victim mana dropped |
| item_astral_compass | counter | fire `hits_needed` arrows, assert caster mana rose (star's `mana_restored`) |
| item_elven_boots / item_welling_boots / item_enchanted_boots | stat | `GetIdealSpeed()` delta after grant; welling also `GetMaxHealth()` delta |
| item_eagle_eye | stat | `CanEntityBeSeenByMyTeam` on an enemy ward/invis unit — if impractical, cast-only tier with explicit report note |
| item_phoenix_shortbow | proc | procModifier modifier_burning_arrow, attemptsFrom "proc_chance" |
| item_jotnar_warbow | proc | procModifier modifier_frost_arrow, attemptsFrom "proc_chance" — ALSO assert victim HP dropped by ≥ frost_damage on the proc arrow (the live bug) |
| item_raiju_longbow | proc | procModifier modifier_lightning_arrow, attemptsFrom "proc_chance" |

Plus one synthetic entry (not catalog): after all 3 elemental bows are owned, assert auto-merge produced `item_elemental_bow` (`shouldMergeElementalBow` path). Implementer: exact modifier/unit names MUST be read from the referenced item TS files, not guessed; the vitest in Step 1 pins the three known ones.

- [ ] **Step 4: Run tests + tstl** → PASS / exit 0.
- [ ] **Step 5: Commit** — `feat(qgate): per-item buy+effect check registry covering full catalog`

---

### Task 3: QualityGate orchestrator

**Files:**
- Create: `src/vscripts/systems/qualityGate/qualityGate.ts`
- Modify: `src/vscripts/systems/e2eBots.ts` (engage-point next to `skillsExerciseEnabled()`)
- Modify: `src/vscripts/GameMode.ts` (register convar if convars are declared there — follow `archer_wars_e2e_skills` precedent exactly)

**Interfaces:**
- Consumes: `ABILITY_CHECKS` (Task 1), `ITEM_CHECKS` (Task 2), `SkillsExercise` cadence constants, `ClassSelect` bot-lock path, `ShopZone.isPlayerInside`, `heroForPlayer`.
- Produces: class `QualityGate { constructor(roster: PlayerID[], shopZone: ShopZone); start(): void }`; console protocol `[QGATE] MARK <phase>/<subject> t=<n>`, `[QGATE] PASS|FAIL <phase> <subject> (<detail>)`, `[QGATE] SUMMARY pass=<n> fail=<n>`, `[QGATE] done`.

- [ ] **Step 1: Failing test for the phase sequencing (pure planner)** — extract a pure `buildGatePlan(kits, catalog)` returning ordered steps `{phase, subject, playerId}`; test: Phase A covers 7 classes × their kit, Phase B covers 19 buys + effect steps + merge step, Phase C single match step; items ordered after abilities.
- [ ] **Step 2: Run to verify fail.**
- [ ] **Step 3: Implement.** Structure (follow `SkillsExercise`'s single self-rescheduling timer exactly — cast tick / verify tick alternation, VERIFY_DELAY 0.6 / CAST_GAP 1.4, MAX_RETRIES 3):
  - **Phase A:** clone SkillsExercise loop but at cast time run `check.snapshot(ctx)` and at verify time require BOTH cooldown-released (existing logic) AND `check.assert(ctx, snap) === undefined`. Missing registry entry for a kit ability = FAIL "uncovered ability". Before each class's block, print `[QGATE] MARK abilities/<heroName> t=<GameRules.GetGameTime()>`.
  - **Phase B buy step per item:** teleport bot inside shop zone (`ShopZone` center — read the zone origin the same way `shopZone.ts` defines it), `PlayerResource.SetGold(playerId, item.cost, true)`, then `CustomGameEventManager` cannot fake a client event server-side — instead call the SAME handler path: refactor `ShopPurchase.onBuyRequest(playerId, itemName)` from `private` to `public onBuyRequest(...)` (one-line change in `systems/shopPurchase.ts`, no behavior change) and invoke it directly. Assert: gold now `< cost` (spent) AND `hero.FindItemInInventory(name)` non-null. Inventory management: after each item's effect step, remove the item (`hero.RemoveItem`) except bows kept for the merge step; boots family bought sequentially with removal between (speed deltas don't stack-confound).
  - **Phase B effect step per item:** dispatch on `ItemCheck.kind` — active → cast+assert like Phase A; stat → grant-time delta; proc/counter/sampled → arrow-loop: cast `archer_arrow` at victim every 2.0s up to `attemptCapForProcChance(GetSpecialValueFor("proc_chance"))` casts, verifying `victim.HasModifier(procModifier)` (or the kind's assert) after each; first success = PASS with `(attempt N/cap)` detail; cap exhausted = FAIL. Keep victim alive: `victim.SetHealth(victim.GetMaxHealth())` before each attempt; caster mana topped up.
  - **Phase C:** print MARK, then hand control to the existing e2e match driver exactly as `e2eBots.start()` does post-skills today (read how `SkillsExercise` completion currently interacts with the match loop and mirror it); PASS when the win-threshold kill flow reaches its end state (grep target the existing `[E2E]` win marker), with a hard timeout FAIL.
  - Engage in `e2eBots.ts`: `qualityGateEnabled()` convar check (`archer_wars_e2e_quality`), same seat-all-7-classes flow as `skillsExerciseEnabled()`, mutually exclusive with plain `e2e_skills` (quality wins, warn if both set).
- [ ] **Step 4: `bunx vitest run` + tstl** → green / exit 0.
- [ ] **Step 5: Commit** — `feat(qgate): quality-gate orchestrator (ability sweep, shop buy+effect sweep, match phase)`

---

### Task 4: VM runner + Mac wrapper

**Files:**
- Create: `scripts/vm-qgate.ps1` (base: copy `scripts/vm-smoke-skills.ps1`, drop hover sweep)
- Modify: `scripts/vm.sh` (add `qgate` subcommand; follow the existing smoke subcommand pattern in that file)
- Modify: `docs/runbooks/` VM runbook if one documents scheduled tasks (add `aw_qgate`)

**Interfaces:**
- Consumes: `[QGATE]` console protocol (Task 3).
- Produces: `C:\aw-qgate-result.txt`, `C:\aw-qgate.mp4`, `C:\aw-qgate-chapters.txt`; pulled to Mac at `./artifacts/qgate/` by `scripts/vm.sh qgate`.

- [ ] **Step 1: Write `vm-qgate.ps1`.** Deltas vs `vm-smoke-skills.ps1`: launch args add `+archer_wars_e2e_quality 1` (keep `+archer_wars_e2e 1 +archer_wars_e2e_kills 5`); `$LoadSeconds = 1200` (sweep ~15 min + match); no hover sweep / no screenshots loop except one per 60s for liveness; log-scan section greps `\[QGATE\]` instead of `\[SKILLS\]`; chapters file: `Select-String "\[QGATE\] MARK" | ForEach-Object { $_.Line } | Out-File C:\aw-qgate-chapters.txt`; terminal verdict:
```powershell
if ($logText -notmatch "\[QGATE\] done") { "QGATE FAIL: never finished"; exit 2 }
elseif ($logText -match "\[QGATE\] SUMMARY pass=(\d+) fail=(\d+)") {
  "QGATE RESULT: pass=$($Matches[1]) fail=$($Matches[2])" | Add-Content $result
  if ([int]$Matches[2] -gt 0) { exit 1 }
}
if (($lines | Select-String -Pattern "Script Error|nil value|stack traceback").Count -gt 0) { exit 1 }
```
- [ ] **Step 2: Register scheduled task `aw_qgate`** on the VM (Interactive principal, session 1 — clone the `aw_smoke_skills` task definition; do this in the same way that task was registered, documented in the VM runbook/`vm-link.ps1`).
- [ ] **Step 3: `vm.sh qgate` subcommand** — start VM if stopped → sync repo to VM → schtasks run `aw_qgate` → poll `C:\aw-qgate-result.txt` for the terminal line (reuse existing polling helper in `vm.sh`) → scp back result/chapters/mp4/console.log to `artifacts/qgate/<timestamp>/` → cat summary + FAIL lines → stop VM.
- [ ] **Step 4: Dry-run the SCRIPT LOGIC only** (no game): `pwsh -NoProfile -Command` parse-section against a fixture console.log containing synthetic `[QGATE]` lines; verify exit codes 0/1/2 paths. (Fixture in `scripts/__fixtures__/qgate-console-sample.log`.)
- [ ] **Step 5: Commit** — `feat(qgate): VM runner, aw_qgate task, vm.sh qgate wrapper with artifact fetch`

---

### Task 5: Gate run #1 + fix loop (execution phase — starts only on Carlos GO)

**Files:** whatever the failures implicate. Known-red seeds to expect:
1. **W/R grapple pull** — reported dead on retail macOS AFTER confirmed fresh load. If Phase A grapple FAILs on VM too → root-cause in `modifier_grapple_pull` reel logic (systematic-debugging; `[GRAPPLE]` prints already in place). If it PASSes on VM → divergence is retail/mac-side; escalate with targeted `[GRAPPLE]` console capture ask from Carlos's client.
2. **Ice bow frost proc** — same triage: Phase B jotnar FAIL on VM → fix `arrowHitPipeline`/KV; PASS on VM → mac-side capture.

- [ ] **Step 1:** `scripts/vm.sh qgate` → collect result + chapters + video.
- [ ] **Step 2:** For each FAIL: watch chaptered video segment, apply systematic-debugging (root cause before fix), fix, unit-test where the logic is pure, commit per fix (`fix(<area>): <root cause> — caught by qgate <phase>/<subject>`).
- [ ] **Step 3:** Rerun gate. Repeat until `pass=N fail=0`, zero script errors, Phase C win reached.
- [ ] **Step 4:** Update memory + `docs/PUBLISHING.md` (Task 6).

---

### Task 6: Publish checklist wiring

**Files:**
- Modify: `docs/PUBLISHING.md` — add "Quality Gate" section: gate must be green on current HEAD (`vm.sh qgate` artifacts attached/dated), plus the 15-min manual Mac sanity checklist (launch → 2 classes → 1 grapple → 1 ice arrow → 1 shop buy → 1 full round → rematch) — catches macOS-client-only rendering the VM can't.

- [ ] **Step 1:** Write section with exact commands and pass criteria (from spec §Gate criteria).
- [ ] **Step 2:** Commit — `docs(publish): quality gate + mac sanity checklist as publish preconditions`

---

## Self-review notes

- Spec coverage: Phase A → Tasks 1+3; Phase B buy+effect → Tasks 2+3; Phase C → Task 3; recording/report/runner → Task 4; fix loop + seeds → Task 5; publish checklist → Task 6. ✔
- Names pinned by reading source where known (`modifier_frost_arrow`, `modifier_burning_arrow`, `modifier_lightning_arrow`, `modifier_grapple_pull/stun`, catalog names); names flagged UNVERIFIED in-plan (fade modifier, ward/bird unit names, sacrificial shield modifier) carry explicit "read the file first" instructions. ✔
- Known risk: `ShopPurchase.onBuyRequest` visibility change is the only production-file touch outside tools-gated code; it is access-modifier-only. ✔
