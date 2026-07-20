# R11 Feedback Batch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Make Shadow's hook/volley show their in-flight rope, make elemental-bow visuals fire only on a cast-time proc (~20% single / ~30% fused all-three), and make the frost/lightning proc arrows legible at gameplay speed.

**Architecture:** The elemental "skin the arrow" decision moves from per-hit (spec 004 US1: every arrow skinned) to a single cast-time roll in the arrow abilities' `OnSpellStart`. A pure roll function decides skin + which elements to apply; the result's elements are stashed in a per-ability registry that `lib/arrowHitPipeline.ts` consumes so look and effect can never disagree. Hook/volley draw a manually-driven meathook rope particle along the projectile path (the same control-point pattern the pull chain already uses). Frost/lightning skins swap to beefier particles plus a caster proc-flash.

**Tech Stack:** TypeScript → Lua (TypeScriptToLua), vitest for pure logic, Dota 2 particle/timer engine APIs, KV (`.txt`) item tuning + localization.

## Global Constraints

- **Bun is the runner:** `bun run test`, `bun run build`. Never edit compiled `game/scripts/vscripts/**/*.lua` directly.
- **Retail macOS sync:** after any build that must reach the local client, run `./scripts/sync-mac.sh` then FULL client restart (see `scripts/sync-mac.sh` header). `bun run build` already injects the modifier-scope shim.
- **Proven-particle rule (spec 003/004):** a particle that renders NOTHING as a linear-projectile `EffectName` may not ship as a skin. Any new projectile particle is provisional until VM frame review confirms it; the revert path is in Task 9.
- **Pure vs engine split:** files imported by vitest (`lib/elementalBow.ts`, the pure exports of `lib/elementalVisuals.ts`, `lib/arrowElementCharge.ts`) must not CALL engine globals at module load. Engine wrappers may reference globals inside function bodies (not evaluated at import) — the existing `arrowProjectileFor(caster)` already does this.
- **Localization:** edit BOTH `game/resource/addon_english.txt` and `game/resource/addon_brazilian.txt`, keep the single UTF-8 BOM, mirror token sets, keep `%%` for literal percent signs.
- **Elements type:** `type Element = "fire" | "frost" | "lightning"` and `ALL_ELEMENTS = ["fire","frost","lightning"]` from `lib/elementalBow.ts`. `VisualElement = Element | "fused"` from `lib/elementalVisuals.ts`.

---

## File Structure

- `src/vscripts/abilities/hookTravelRope.ts` — NEW. Engine helper: draws + ticks the meathook rope along a projectile path, returns a destroy callback.
- `src/vscripts/abilities/archer_hook.ts` — MODIFY. Spawn a travel rope on cast, destroy on hit.
- `src/vscripts/abilities/archer_grapple_volley.ts` — MODIFY. Spawn one travel rope per volley hook (self-expiring).
- `src/vscripts/lib/arrowElementCharge.ts` — NEW. Per-ability registry of the elements a cast's arrows should apply. Pure, vitest-covered.
- `src/vscripts/lib/elementalVisuals.ts` — MODIFY. Add pure `winningBowVisual` + `rollArrowVisual`; add engine wrapper `rollArrowVisualFor` (roll + stash + proc flash); relocate `forceShowcaseProc` here.
- `src/vscripts/lib/elementalBow.ts` — MODIFY. Remove `rollElementalProcs` + its all-roll path (retired with `all_proc_chance`). Keep `Element`, `ALL_ELEMENTS`, `ELEMENTAL_BOW_*`, `shouldMergeElementalBow`.
- `src/vscripts/lib/arrowHitPipeline.ts` — MODIFY. Replace the 4 per-hit elemental blocks with one `arrowElementCharge` consumer. Remove `forceShowcaseProc` + `rollElementalProcs`/`ALL_ELEMENTS` imports.
- `src/vscripts/abilities/archer_arrow.ts`, `archer_spread_shot.ts`, `archer_sniper_shot.ts`, `archer_explosive_arrow.ts` — MODIFY. Use `rollArrowVisualFor(caster, this)` for `EffectName` instead of `arrowProjectileFor(caster)`.
- `src/vscripts/lib/__tests__/elementalVisuals.test.ts` — MODIFY. Add `winningBowVisual` + `rollArrowVisual` cases.
- `src/vscripts/lib/__tests__/elementalBow.test.ts` — MODIFY. Delete the `rollElementalProcs` describe block.
- `tests/arrowElementCharge.test.ts` — NEW. Registry set/get/clear + overwrite.
- `game/scripts/npc/npc_items_custom.txt` — MODIFY. `proc_chance` 20 for three singles, 30 for fused, delete `all_proc_chance`.
- `game/resource/addon_english.txt`, `addon_brazilian.txt` — MODIFY. Bow tooltips (20% singles, 30% fused all-three).
- `src/vscripts/GameMode.ts` — no change needed (precache loops `PROJECTILE_BY_ELEMENT`); Task 9 only changes the map values.
- `src/vscripts/items/item_elemental_bow.ts` — MODIFY. Doc comment: drop `all_proc_chance`/`rollElementalProcs` reference.

---

## Task 1: Hook travel rope helper + wire archer_hook

**Files:**
- Create: `src/vscripts/abilities/hookTravelRope.ts`
- Modify: `src/vscripts/abilities/archer_hook.ts`

**Interfaces:**
- Produces: `spawnHookTravelRope(caster: CDOTA_BaseNPC, spawnOrigin: Vector, dir: Vector, speed: number, range: number): () => void` — creates the rope, returns an idempotent destroy callback.

This helper is engine-only (particles + timers); it has no vitest. Verify by typecheck/build here and VM frames in Task 10.

- [ ] **Step 1: Create the helper**

```typescript
// src/vscripts/abilities/hookTravelRope.ts
/**
 * Draws Pudge's meathook rope along a hook/grapple projectile's flight path.
 *
 * WHY: `pudge_meathook.vpcf` is a rope/beam particle — as a bare
 * CreateLinearProjectile `EffectName` it renders NOTHING (R11 report: "dont
 * show the progress state — the hook going"). It only draws between control
 * points, exactly like `modifier_grapple_pull`'s reel chain. So we spawn it
 * manually: CP0 follows the caster's hand, CP1 is ticked along the computed
 * path (spawnOrigin + dir * speed * elapsed), CP2 carries the speed the
 * particle uses for its rope segment animation. Self-expires after the
 * flight time (range / speed); callers may also destroy it early (on grab)
 * via the returned callback so the pull chain takes over cleanly.
 */
const HOOK_ROPE_PARTICLE = "particles/units/heroes/hero_pudge/pudge_meathook.vpcf";
const ROPE_TICK = 0.03;

export function spawnHookTravelRope(
    caster: CDOTA_BaseNPC,
    spawnOrigin: Vector,
    dir: Vector,
    speed: number,
    range: number,
): () => void {
    const pfx = ParticleManager.CreateParticle(HOOK_ROPE_PARTICLE, ParticleAttachment.CUSTOMORIGIN, caster);
    ParticleManager.SetParticleControlEnt(
        pfx,
        0,
        caster,
        ParticleAttachment.ABSORIGIN_FOLLOW,
        "attach_hitloc",
        caster.GetAbsOrigin(),
        true,
    );
    ParticleManager.SetParticleControl(pfx, 1, spawnOrigin);
    ParticleManager.SetParticleControl(pfx, 2, Vector(speed, 0, 0));

    const start = GameRules.GetGameTime();
    const maxTime = speed > 0 ? range / speed : 0;
    let destroyed = false;

    const destroy = (): void => {
        if (destroyed) return;
        destroyed = true;
        ParticleManager.DestroyParticle(pfx, false);
        ParticleManager.ReleaseParticleIndex(pfx);
    };

    Timers.CreateTimer(ROPE_TICK, () => {
        if (destroyed) return undefined;
        const elapsed = GameRules.GetGameTime() - start;
        if (elapsed >= maxTime) {
            destroy();
            return undefined;
        }
        const tip = (spawnOrigin + dir * speed * elapsed) as Vector;
        ParticleManager.SetParticleControl(pfx, 1, tip);
        return ROPE_TICK;
    });

    return destroy;
}
```

- [ ] **Step 2: Wire it into archer_hook**

In `src/vscripts/abilities/archer_hook.ts`, add the import and a private field, spawn the rope after `CreateLinearProjectile`, and destroy it on hit.

Add import near the top (after the existing `import "../modifiers/modifier_grapple_pull";`):

```typescript
import { spawnHookTravelRope } from "./hookTravelRope";
```

Change the class to hold the destroy callback and drive the rope. Replace the class body's `OnSpellStart` tail and `OnProjectileHit` head:

Add a field just after the `export class archer_hook extends BaseAbility {` line:

```typescript
    private travelRopeDestroy: (() => void) | undefined = undefined;
```

Immediately AFTER the `caster.EmitSound("Hero_Pudge.RotatingHook");` line in `OnSpellStart`, add:

```typescript
        this.travelRopeDestroy = spawnHookTravelRope(
            caster,
            (origin + dir * 60) as Vector,
            dir,
            this.GetSpecialValueFor("speed"),
            this.GetSpecialValueFor("range"),
        );
```

At the very START of `OnProjectileHit` (before the existing `print(...)`), add:

```typescript
        if (this.travelRopeDestroy) {
            this.travelRopeDestroy();
            this.travelRopeDestroy = undefined;
        }
```

- [ ] **Step 3: Typecheck + build**

Run: `bun run build:vscripts`
Expected: compiles; only the known benign TSTL truthiness warnings (scout_bird / archer_ward / burning_arrow). No errors mentioning `hookTravelRope` or `archer_hook`.

- [ ] **Step 4: Commit**

```bash
git add src/vscripts/abilities/hookTravelRope.ts src/vscripts/abilities/archer_hook.ts
git commit -m "feat(r11): hook travel rope — draw the meathook chain in flight (archer_hook)"
```

---

## Task 2: Wire archer_grapple_volley to the travel rope

**Files:**
- Modify: `src/vscripts/abilities/archer_grapple_volley.ts`

**Interfaces:**
- Consumes: `spawnHookTravelRope` from Task 1.

Each of the 3 volley hooks gets its own rope. They self-expire at flight time (we don't destroy per-hit — `OnProjectileHit` can't tell which of the 3 projectiles hit, and 3 fanned hooks flying to range reads correctly for a cone volley).

- [ ] **Step 1: Add the import**

In `src/vscripts/abilities/archer_grapple_volley.ts`, after `import "../modifiers/modifier_grapple_pull";`:

```typescript
import { spawnHookTravelRope } from "./hookTravelRope";
```

- [ ] **Step 2: Spawn a rope per volley hook**

Inside the `for (const angleDeg of VOLLEY_ANGLES_DEGREES)` loop, immediately AFTER the `ProjectileManager.CreateLinearProjectile({...});` call, add:

```typescript
            spawnHookTravelRope(caster, (origin + dir * 60) as Vector, dir, speed, range);
```

(`caster`, `origin`, `dir`, `speed`, `range` are all already in scope in that loop.)

- [ ] **Step 3: Typecheck + build**

Run: `bun run build:vscripts`
Expected: compiles; no errors mentioning `archer_grapple_volley`.

- [ ] **Step 4: Commit**

```bash
git add src/vscripts/abilities/archer_grapple_volley.ts
git commit -m "feat(r11): grapple volley draws a travel rope per hook"
```

---

## Task 3: Pure roll — winningBowVisual + rollArrowVisual

**Files:**
- Modify: `src/vscripts/lib/elementalVisuals.ts`
- Test: `src/vscripts/lib/__tests__/elementalVisuals.test.ts`

**Interfaces:**
- Produces:
  - `winningBowVisual(itemNames: readonly string[]): BowVisual | undefined` — the highest-precedence carried bow (fused > fire > frost > lightning).
  - `interface ArrowVisualRoll { skin?: string; elements: Element[] }`
  - `rollArrowVisual(visual: BowVisual | undefined, procRoll: number, procChance: number): ArrowVisualRoll` — on proc (`procRoll < procChance`) returns that bow's skin + elements (fused → all three; single → its one element); otherwise `{ elements: [] }` (no skin → ability default).

- [ ] **Step 1: Write the failing test**

Add to `src/vscripts/lib/__tests__/elementalVisuals.test.ts` (add the imports to the existing top import line from `../elementalVisuals`):

```typescript
import { ALL_ELEMENTS } from "../elementalBow";
import { rollArrowVisual, winningBowVisual } from "../elementalVisuals";

describe("winningBowVisual precedence (R11)", () => {
    it("undefined when no bow carried", () => {
        expect(winningBowVisual([])).toBeUndefined();
        expect(winningBowVisual(["item_eagle_eye"])).toBeUndefined();
    });

    it("fused wins over any single", () => {
        expect(winningBowVisual(["item_phoenix_shortbow", "item_elemental_bow"])!.element).toBe("fused");
    });

    it("among singles fire > frost > lightning", () => {
        expect(winningBowVisual(["item_jotnar_warbow", "item_phoenix_shortbow"])!.element).toBe("fire");
        expect(winningBowVisual(["item_raiju_longbow", "item_jotnar_warbow"])!.element).toBe("frost");
        expect(winningBowVisual(["item_raiju_longbow"])!.element).toBe("lightning");
    });
});

describe("rollArrowVisual (R11 cast-time proc)", () => {
    const fused = winningBowVisual(["item_elemental_bow"])!;
    const fire = winningBowVisual(["item_phoenix_shortbow"])!;
    const lightning = winningBowVisual(["item_raiju_longbow"])!;

    it("no bow → no skin, no elements", () => {
        expect(rollArrowVisual(undefined, 0, 30)).toEqual({ elements: [] });
    });

    it("miss (roll >= chance) → no skin, no elements (strict <)", () => {
        expect(rollArrowVisual(fire, 20, 20)).toEqual({ elements: [] });
        expect(rollArrowVisual(fire, 99, 20)).toEqual({ elements: [] });
    });

    it("single proc → that bow's skin + its one element", () => {
        expect(rollArrowVisual(fire, 0, 20)).toEqual({ skin: fire.projectile, elements: ["fire"] });
        expect(rollArrowVisual(lightning, 19.9, 20)).toEqual({
            skin: lightning.projectile,
            elements: ["lightning"],
        });
    });

    it("fused proc → fused skin + ALL THREE elements in parallel", () => {
        expect(rollArrowVisual(fused, 0, 30)).toEqual({
            skin: fused.projectile,
            elements: [...ALL_ELEMENTS],
        });
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test -- elementalVisuals`
Expected: FAIL — `winningBowVisual` / `rollArrowVisual` are not exported.

- [ ] **Step 3: Implement the pure functions**

In `src/vscripts/lib/elementalVisuals.ts`, add the `Element` + `ALL_ELEMENTS` import to the existing first import line so it reads:

```typescript
import { ALL_ELEMENTS, ELEMENTAL_BOW_ITEM, type Element } from "./elementalBow";
```

Then add, right AFTER the existing `arrowProjectileForItems` function:

```typescript
export interface ArrowVisualRoll {
    /** Projectile particle to skin this cast's arrows with. Undefined = ability default. */
    skin?: string;
    /** Elements to apply on hit; empty when the cast did not proc. */
    elements: Element[];
}

/** The highest-precedence elemental bow carried (fused > fire > frost > lightning), or undefined. */
export function winningBowVisual(itemNames: readonly string[]): BowVisual | undefined {
    let best: BowVisual | undefined;
    for (const visual of BOW_VISUALS) {
        if (!itemNames.includes(visual.itemName)) continue;
        if (!best || visual.priority < best.priority) best = visual;
    }
    return best;
}

/**
 * R11: a single cast-time roll decides whether this shot is an elemental arrow.
 * On proc (procRoll < procChance) the arrow is skinned AND its hit is guaranteed
 * to apply the element(s): a single bow applies its one element, the fused bow
 * applies all three in parallel. On a miss the arrow is plain and applies nothing
 * — so ~1 in 5 (single) / ~3 in 10 (fused) arrows visibly mean a proc.
 */
export function rollArrowVisual(
    visual: BowVisual | undefined,
    procRoll: number,
    procChance: number,
): ArrowVisualRoll {
    if (!visual || procRoll >= procChance) return { elements: [] };
    const elements: Element[] = visual.element === "fused" ? [...ALL_ELEMENTS] : [visual.element];
    return { skin: visual.projectile, elements };
}
```

Also refactor `arrowProjectileForItems` to reuse the new helper (DRY) — replace its body with:

```typescript
export function arrowProjectileForItems(itemNames: readonly string[]): string | undefined {
    return winningBowVisual(itemNames)?.projectile;
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test -- elementalVisuals`
Expected: PASS (new blocks + existing `arrowProjectileForItems`/`BOW_VISUALS`/`VICTIM_FX` blocks all green).

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/lib/elementalVisuals.ts src/vscripts/lib/__tests__/elementalVisuals.test.ts
git commit -m "feat(r11): pure cast-time elemental roll (winningBowVisual + rollArrowVisual)"
```

---

## Task 4: Per-ability element charge registry

**Files:**
- Create: `src/vscripts/lib/arrowElementCharge.ts`
- Test: `tests/arrowElementCharge.test.ts`

**Interfaces:**
- Produces: singleton `arrowElementCharge` with `set(abilityId: number, elements: Element[]): void`, `get(abilityId: number): Element[]` (returns `[]` when unset), `clear(abilityId: number): void`.

- [ ] **Step 1: Write the failing test**

```typescript
// tests/arrowElementCharge.test.ts
import { describe, expect, it } from "vitest";
import { ArrowElementChargeStore } from "../src/vscripts/lib/arrowElementCharge";

describe("ArrowElementChargeStore", () => {
    it("returns [] for an unknown ability", () => {
        expect(new ArrowElementChargeStore().get(42)).toEqual([]);
    });

    it("stores and reads without clearing (multi-projectile casts read repeatedly)", () => {
        const store = new ArrowElementChargeStore();
        store.set(7, ["fire", "frost", "lightning"]);
        expect(store.get(7)).toEqual(["fire", "frost", "lightning"]);
        expect(store.get(7)).toEqual(["fire", "frost", "lightning"]);
    });

    it("a new cast overwrites the prior roll for the same ability", () => {
        const store = new ArrowElementChargeStore();
        store.set(7, ["fire"]);
        store.set(7, []);
        expect(store.get(7)).toEqual([]);
    });

    it("clear removes the entry", () => {
        const store = new ArrowElementChargeStore();
        store.set(7, ["frost"]);
        store.clear(7);
        expect(store.get(7)).toEqual([]);
    });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `bun run test -- arrowElementCharge`
Expected: FAIL — module not found.

- [ ] **Step 3: Implement the registry**

```typescript
// src/vscripts/lib/arrowElementCharge.ts
import type { Element } from "./elementalBow";

/**
 * Per-ability record of the elements a cast's arrows should apply on hit.
 *
 * R11 moved the elemental proc from hit-time to a single cast-time roll
 * (lib/elementalVisuals.ts#rollArrowVisual). The arrow ability's OnSpellStart
 * stashes the rolled elements keyed by the ability's entindex; every projectile
 * that cast fires (e.g. Spread Shot's 3 cone arrows) reads the SAME stash on
 * hit via lib/arrowHitPipeline.ts, so the arrow's look and its effect can never
 * disagree. Kept pure (keyed by a plain number) so it is unit-testable.
 *
 * Read is non-consuming: a multi-projectile cast hits several times off one
 * roll. A later cast of the same ability overwrites the entry (accepted edge:
 * an in-flight arrow from the prior cast then uses the newer roll — rare under
 * real cooldowns, not worth per-projectile bookkeeping).
 */
export class ArrowElementChargeStore {
    private byAbility = new Map<number, Element[]>();

    set(abilityId: number, elements: Element[]): void {
        this.byAbility.set(abilityId, elements);
    }

    get(abilityId: number): Element[] {
        return this.byAbility.get(abilityId) ?? [];
    }

    clear(abilityId: number): void {
        this.byAbility.delete(abilityId);
    }
}

/** Process-wide singleton shared by the arrow abilities and the hit pipeline. */
export const arrowElementCharge = new ArrowElementChargeStore();
```

- [ ] **Step 4: Run test to verify it passes**

Run: `bun run test -- arrowElementCharge`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/lib/arrowElementCharge.ts tests/arrowElementCharge.test.ts
git commit -m "feat(r11): per-ability element charge registry (cast roll -> hit apply)"
```

---

## Task 5: Engine wrapper — roll, stash, proc flash

**Files:**
- Modify: `src/vscripts/lib/elementalVisuals.ts`

**Interfaces:**
- Consumes: `winningBowVisual`, `rollArrowVisual` (Task 3); `arrowElementCharge` (Task 4); `VICTIM_FX` (existing).
- Produces: `rollArrowVisualFor(caster: CDOTA_BaseNPC, ability: CDOTA_Ability_Lua): string | undefined` — reads inventory, rolls once, stashes elements for the ability, spawns the caster proc-flash on a proc, returns the skin (or undefined for the ability default).

This wrapper is engine-only (no vitest); the pure roll it calls is covered by Task 3.

- [ ] **Step 1: Add imports**

At the top of `src/vscripts/lib/elementalVisuals.ts`, add:

```typescript
import { arrowElementCharge } from "./arrowElementCharge";
```

- [ ] **Step 2: Relocate forceShowcaseProc + add the wrapper**

Add near the bottom of `src/vscripts/lib/elementalVisuals.ts` (after `arrowProjectileFor`):

```typescript
/**
 * Showcase-only (spec 002 US3): force the elemental proc so the demo arrow is
 * skinned and lands its effect on the FIRST fired arrow instead of waiting on a
 * ~20%/~30% roll. Gated on tools mode + the `archer_wars_e2e_showcase` convar
 * (the quality gate never sets it, so normal probabilistic play is unchanged).
 * Relocated here from lib/arrowHitPipeline.ts in R11 when the roll moved to cast
 * time.
 */
function forceShowcaseProc(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0;
}

/** ~1s caster flash so the proc moment reads even if the projectile skin is thin. */
const PROC_FLASH_DURATION = 1.0;

function spawnProcFlash(caster: CDOTA_BaseNPC, elements: Element[]): void {
    for (const element of elements) {
        const pfx = ParticleManager.CreateParticle(
            VICTIM_FX[element].effect,
            ParticleAttachment.ABSORIGIN_FOLLOW,
            caster,
        );
        ParticleManager.SetParticleControlEnt(
            pfx,
            0,
            caster,
            ParticleAttachment.ABSORIGIN_FOLLOW,
            "attach_hitloc",
            caster.GetAbsOrigin(),
            true,
        );
        Timers.CreateTimer(PROC_FLASH_DURATION, () => {
            ParticleManager.DestroyParticle(pfx, false);
            ParticleManager.ReleaseParticleIndex(pfx);
            return undefined;
        });
    }
}

/**
 * R11 cast-time entry point. Rolls once for this cast, stashes the elements the
 * hit pipeline must apply (keyed by the ability's entindex), flashes the caster
 * on a proc, and returns the projectile skin (undefined = ability default).
 * Called from every arrow ability's OnSpellStart for its `EffectName`.
 */
export function rollArrowVisualFor(caster: CDOTA_BaseNPC, ability: CDOTA_Ability_Lua): string | undefined {
    const carried: string[] = [];
    for (const visual of BOW_VISUALS) {
        if (caster.FindItemInInventory(visual.itemName)) carried.push(visual.itemName);
    }
    const visual = winningBowVisual(carried);
    if (!visual) {
        arrowElementCharge.clear(ability.entindex());
        return undefined;
    }
    const item = caster.FindItemInInventory(visual.itemName);
    const procChance = item ? item.GetSpecialValueFor("proc_chance") : 0;
    // Force a proc in showcase by rolling below any positive chance.
    const procRoll = forceShowcaseProc() ? -1 : RandomFloat(0, 100);
    const result = rollArrowVisual(visual, procRoll, procChance);
    arrowElementCharge.set(ability.entindex(), result.elements);
    if (result.elements.length > 0) spawnProcFlash(caster, result.elements);
    return result.skin;
}
```

- [ ] **Step 3: Typecheck + build**

Run: `bun run build:vscripts`
Expected: compiles; no errors in `elementalVisuals`.

- [ ] **Step 4: Run tests (pure exports still import cleanly)**

Run: `bun run test -- elementalVisuals`
Expected: PASS — adding engine wrappers must not break the pure test imports.

- [ ] **Step 5: Commit**

```bash
git add src/vscripts/lib/elementalVisuals.ts
git commit -m "feat(r11): engine wrapper rollArrowVisualFor — roll, stash, caster proc flash"
```

---

## Task 6: Arrow abilities use the cast-time roll

**Files:**
- Modify: `src/vscripts/abilities/archer_arrow.ts`, `archer_spread_shot.ts`, `archer_sniper_shot.ts`, `archer_explosive_arrow.ts`

**Interfaces:**
- Consumes: `rollArrowVisualFor` (Task 5).

Each ability currently imports `arrowProjectileFor` and calls it inline in the `EffectName`. Replace with a single `rollArrowVisualFor(caster, this)` computed ONCE before firing (important for `archer_spread_shot`, which fires 3 projectiles — the roll must be shared).

- [ ] **Step 1: archer_arrow**

In `src/vscripts/abilities/archer_arrow.ts`:
- Change the import `import { arrowProjectileFor } from "../lib/elementalVisuals";` to `import { rollArrowVisualFor } from "../lib/elementalVisuals";`
- In `OnSpellStart`, before the `ProjectileManager.CreateLinearProjectile({` call, add:
```typescript
        const arrowSkin = rollArrowVisualFor(caster, this);
```
- Change the `EffectName:` line to:
```typescript
            EffectName: arrowSkin ?? "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
```

- [ ] **Step 2: archer_spread_shot**

In `src/vscripts/abilities/archer_spread_shot.ts`:
- Change the import to `import { rollArrowVisualFor } from "../lib/elementalVisuals";`
- In `OnSpellStart`, BEFORE the `for (const angleDeg of SPREAD_ANGLES_DEGREES)` loop, add:
```typescript
        const arrowSkin = rollArrowVisualFor(caster, this);
```
- Inside the loop, change the `EffectName:` line to:
```typescript
                EffectName: arrowSkin ?? "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf",
```

- [ ] **Step 3: archer_sniper_shot**

In `src/vscripts/abilities/archer_sniper_shot.ts`:
- Change the import to `import { rollArrowVisualFor } from "../lib/elementalVisuals";`
- In `OnSpellStart`, before the `ProjectileManager.CreateLinearProjectile({` call, add:
```typescript
        const arrowSkin = rollArrowVisualFor(caster, this);
```
- Change the `EffectName:` line to:
```typescript
            EffectName: arrowSkin ?? "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
```

- [ ] **Step 4: archer_explosive_arrow**

In `src/vscripts/abilities/archer_explosive_arrow.ts`:
- Change the import to `import { rollArrowVisualFor } from "../lib/elementalVisuals";`
- In `OnSpellStart`, before the `ProjectileManager.CreateLinearProjectile({` call, add:
```typescript
        const arrowSkin = rollArrowVisualFor(caster, this);
```
- Change the `EffectName:` line to:
```typescript
            EffectName: arrowSkin ?? "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
```

- [ ] **Step 5: Typecheck + build**

Run: `bun run build:vscripts`
Expected: compiles; no `arrowProjectileFor` references remain in these 4 files (grep to confirm): `grep -rn "arrowProjectileFor" src/vscripts/abilities` → no results.

- [ ] **Step 6: Commit**

```bash
git add src/vscripts/abilities/archer_arrow.ts src/vscripts/abilities/archer_spread_shot.ts src/vscripts/abilities/archer_sniper_shot.ts src/vscripts/abilities/archer_explosive_arrow.ts
git commit -m "feat(r11): arrow abilities skin via cast-time roll (proc-only elemental arrows)"
```

---

## Task 7: Hit pipeline consumes the charge; retire rollElementalProcs

**Files:**
- Modify: `src/vscripts/lib/arrowHitPipeline.ts`
- Modify: `src/vscripts/lib/elementalBow.ts`
- Modify: `src/vscripts/lib/__tests__/elementalBow.test.ts`
- Modify: `src/vscripts/items/item_elemental_bow.ts`

**Interfaces:**
- Consumes: `arrowElementCharge` (Task 4), `applyElementalEffect` (existing, unchanged), `ELEMENTAL_BOW_ITEM` (existing).

- [ ] **Step 1: Update the elementalBow.test.ts (remove retired roll)**

In `src/vscripts/lib/__tests__/elementalBow.test.ts`, DELETE the entire `describe("rollElementalProcs", ...)` block (lines 29–49) and remove `rollElementalProcs` + `ALL_ELEMENTS` from the top import, leaving:

```typescript
import { ELEMENTAL_BOW_COMPONENTS, shouldMergeElementalBow } from "../elementalBow";
```

- [ ] **Step 2: Run test to verify it fails to compile / references drop**

Run: `bun run test -- elementalBow`
Expected: PASS for `shouldMergeElementalBow` (the `rollElementalProcs` block is gone). If vitest still resolves the old export, that's fine — the removal happens in Step 3.

- [ ] **Step 3: Remove rollElementalProcs from elementalBow.ts**

In `src/vscripts/lib/elementalBow.ts`, DELETE the `ElementalRolls` interface and the `rollElementalProcs` function (lines 31–53). Keep `Element`, `ALL_ELEMENTS`, `ELEMENTAL_BOW_COMPONENTS`, `ELEMENTAL_BOW_ITEM`, `shouldMergeElementalBow`. Update the file's top doc comment line that mentions `rollElementalProcs` to read:

```typescript
 * The engine halves live elsewhere: `systems/shopPurchase.ts` performs the
 * inventory swap after a buy; `lib/elementalVisuals.ts` rolls each cast's
 * elemental proc and `lib/arrowHitPipeline.ts` applies the rolled elements.
```

- [ ] **Step 4: Rewrite the pipeline's elemental block**

In `src/vscripts/lib/arrowHitPipeline.ts`:

Change the top import line from:
```typescript
import { ALL_ELEMENTS, ELEMENTAL_BOW_ITEM, rollElementalProcs, type Element } from "./elementalBow";
```
to:
```typescript
import { ELEMENTAL_BOW_ITEM, type Element } from "./elementalBow";
import { arrowElementCharge } from "./arrowElementCharge";
```

DELETE the `forceShowcaseProc` function (lines 12–14) and its doc comment (lines 5–11) — it now lives in `lib/elementalVisuals.ts`.

REPLACE the whole elemental section — the `// Elemental Bow …` block AND the three single-bow blocks (`// Phoenix Shortbow …`, `// Jötnar's Warbow …`, `// Raiju's Longbow …`, original lines 170–211) — with this single consumer:

```typescript
    // Elemental arrows (R11): the element(s) were decided at cast time
    // (lib/elementalVisuals.ts#rollArrowVisualFor, stashed in arrowElementCharge)
    // so the arrow's look and its effect always agree. Apply exactly those.
    // The tuning values come off the fused bow when carried (its KV mirrors
    // every component value), else off the matching single bow.
    const chargedElements = arrowElementCharge.get(ability.entindex());
    if (chargedElements.length > 0) {
        const sourceItem =
            caster.FindItemInInventory(ELEMENTAL_BOW_ITEM) ??
            caster.FindItemInInventory("item_phoenix_shortbow") ??
            caster.FindItemInInventory("item_jotnar_warbow") ??
            caster.FindItemInInventory("item_raiju_longbow");
        if (sourceItem) {
            for (const element of chargedElements) {
                applyElementalEffect(element, sourceItem, caster, target, ability);
            }
        }
    }
```

(The `applyElementalEffect` signature and body are unchanged. Its param type stays `element: Element`.)

- [ ] **Step 5: Fix item_elemental_bow.ts doc comment**

In `src/vscripts/items/item_elemental_bow.ts`, update the comment that references `rollElementalProcs` / `all_proc_chance` (around lines 11–12) to:

```typescript
 * behavior is driven centrally: `lib/elementalVisuals.ts` rolls the proc at
 * cast time and `lib/arrowHitPipeline.ts` applies the rolled element(s),
 * reading this item's `AbilityValues` (proc_chance plus the mirrored
```

(Keep the remainder of the sentence/comment intact; just drop the `all_proc_chance` mention and the `rollElementalProcs` name.)

- [ ] **Step 6: Full build + tests**

Run: `bun run build:vscripts && bun run test`
Expected: compiles (only benign truthiness warnings); all vitest green. Confirm no stale references: `grep -rn "rollElementalProcs\|all_proc_chance\|forceShowcaseProc" src/vscripts/lib/arrowHitPipeline.ts src/vscripts/lib/elementalBow.ts` → no results.

- [ ] **Step 7: Commit**

```bash
git add src/vscripts/lib/arrowHitPipeline.ts src/vscripts/lib/elementalBow.ts src/vscripts/lib/__tests__/elementalBow.test.ts src/vscripts/items/item_elemental_bow.ts
git commit -m "feat(r11): hit pipeline applies cast-rolled elements; retire hit-time proc roll"
```

---

## Task 8: KV proc chances + tooltips

**Files:**
- Modify: `game/scripts/npc/npc_items_custom.txt`
- Modify: `game/resource/addon_english.txt`, `game/resource/addon_brazilian.txt`

- [ ] **Step 1: Update proc_chance values + remove all_proc_chance**

In `game/scripts/npc/npc_items_custom.txt`:
- `item_phoenix_shortbow` AbilityValues: `"proc_chance" "18"` → `"proc_chance" "20"`.
- `item_jotnar_warbow` AbilityValues: `"proc_chance" "100"` → `"proc_chance" "20"`.
- `item_raiju_longbow` AbilityValues: `"proc_chance" "15"` → `"proc_chance" "20"`.
- `item_elemental_bow` AbilityValues: `"proc_chance" "25"` → `"proc_chance" "30"`, and DELETE the `"all_proc_chance" "20"` line.
- Update the `item_elemental_bow` comment above it that reads "all_proc_chance (of procs) fires ALL THREE elements, otherwise one" to: "proc_chance rolls each arrow at cast; on a proc the fused bow fires ALL THREE elements at once (lib/elementalVisuals.ts)."

- [ ] **Step 2: Update English tooltips**

In `game/resource/addon_english.txt`, replace these 4 description lines:

```
		"DOTA_Tooltip_ability_item_phoenix_shortbow_Description"	"Fire arrows: 20%% chance on each shot to ignite the target, burning for 12 damage per tick over 4 seconds. Own all three elemental bows and they fuse into the Elemental Bow."
		"DOTA_Tooltip_ability_item_jotnar_warbow_Description"	"Frost arrows: 20%% chance on each shot to slow the target by 50%% for 1.5 seconds. Own all three elemental bows and they fuse into the Elemental Bow."
		"DOTA_Tooltip_ability_item_raiju_longbow_Description"	"Lightning arrows: 20%% chance on each shot to fire a faster arrow that shreds 4 armor for 3 seconds. Own all three elemental bows and they fuse into the Elemental Bow."
		"DOTA_Tooltip_ability_item_elemental_bow_Description"	"Fire, frost and lightning fused into one string. Each arrow has a 30%% chance to unleash ALL THREE elements at once — burn, slow and armor shred together."
```

- [ ] **Step 3: Update pt-BR tooltips**

In `game/resource/addon_brazilian.txt`, replace the matching 4 lines:

```
		"DOTA_Tooltip_ability_item_phoenix_shortbow_Description"	"Flechas de fogo: 20%% de chance a cada disparo de incendiar o alvo, causando 12 de dano por tique durante 4 segundos. Possua os tres arcos elementais e eles se fundem no Arco Elemental."
		"DOTA_Tooltip_ability_item_jotnar_warbow_Description"	"Flechas de gelo: 20%% de chance a cada disparo de reduzir a velocidade do alvo em 50%% por 1.5 segundos. Possua os tres arcos elementais e eles se fundem no Arco Elemental."
		"DOTA_Tooltip_ability_item_raiju_longbow_Description"	"Flechas de raio: 20%% de chance a cada disparo de disparar uma flecha mais rapida que remove 4 de armadura por 3 segundos. Possua os tres arcos elementais e eles se fundem no Arco Elemental."
		"DOTA_Tooltip_ability_item_elemental_bow_Description"	"Fogo, gelo e raio fundidos em uma so corda. Cada flecha tem 30%% de chance de liberar OS TRES elementos de uma vez — queimadura, lentidao e reducao de armadura juntos."
```

- [ ] **Step 4: Localization test**

Run: `bun run test -- localization`
Expected: PASS (token sets still mirror between en and pt-BR; BOM intact).

- [ ] **Step 5: Commit**

```bash
git add game/scripts/npc/npc_items_custom.txt game/resource/addon_english.txt game/resource/addon_brazilian.txt
git commit -m "balance(r11): elemental proc 20%% singles / 30%% fused all-three; retire all_proc_chance + refresh tooltips"
```

---

## Task 9: Legible frost + lightning skins (VM-gated swap)

**Files:**
- Modify: `src/vscripts/lib/elementalVisuals.ts` (`PROJECTILE_BY_ELEMENT`)

Precache auto-follows this map (`GameMode.Precache` loops `PROJECTILE_BY_ELEMENT`), so no GameMode edit is needed. This swap is PROVISIONAL — Task 10's VM frame review confirms or reverts each element.

- [ ] **Step 1: Swap the frost + lightning projectile particles**

In `src/vscripts/lib/elementalVisuals.ts`, in `PROJECTILE_BY_ELEMENT`, change:

```typescript
export const PROJECTILE_BY_ELEMENT: Record<VisualElement, string> = {
    fire: "particles/units/heroes/hero_lina/lina_spell_dragon_slave.vpcf",
    frost: "particles/units/heroes/hero_winter_wyvern/wyvern_arctic_burn_attack.vpcf",
    lightning: "particles/units/heroes/hero_razor/razor_base_attack.vpcf",
    fused: "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf",
};
```

Update the file header's "Fallbacks" comment block (lines ~16–19) to note the frost/lightning swaps are now the primaries (R11), pending VM verification, with the previous `drow_frost_arrow` / `zuus_base_attack` as the revert targets.

- [ ] **Step 2: Build + tests (catalog still 4 distinct paths)**

Run: `bun run build:vscripts && bun run test -- elementalVisuals`
Expected: PASS — `BOW_VISUALS` still maps to 4 mutually-distinct `particles/….vpcf` paths.

- [ ] **Step 3: Commit**

```bash
git add src/vscripts/lib/elementalVisuals.ts
git commit -m "feat(r11): beefier frost/lightning arrow skins (provisional, VM-gated)"
```

---

## Task 10: Full verification — build, sync, VM frame review

**Files:** none (verification only). Uses `superpowers:verification-before-completion`.

- [ ] **Step 1: Full unit suite + build with modifier shim**

Run: `bun run test && bun run build`
Expected: all vitest green; build ends with `inject-modifier-globals: N file(s) injected`.

- [ ] **Step 2: Sync to the Mac client**

Run: `./scripts/sync-mac.sh`
Expected: 4 "synced …" lines. (User must FULLY quit + relaunch Dota to load the new lua.)

- [ ] **Step 3: VM showcase record + frame review (Phase B)**

Per CLAUDE.md testing strategy step 2 (Windows GPU VM) — coordinate with the user if a VM run is needed (check the parallel-session memory before any VM/branch action). Record via `scripts/vm-showcase.ps1`, then extract frames (`scripts/extract-frames.sh`). Verify on the frames:
  - Hook (W) shows the meathook chain extending from Shadow toward the cursor DURING flight, then the pull chain on grab; Grapple Volley (R) shows a chain per hook.
  - Elemental arrows: between procs the arrow uses the default (plain) skin; a proc arrow is skinned; the caster shows the proc flash.
  - Frost skin (`wyvern_arctic_burn_attack`) and lightning skin (`razor_base_attack`) are legible at gameplay speed. **If either renders nothing, revert THAT element's entry in `PROJECTILE_BY_ELEMENT` to its prior value (`drow_frost_arrow` / `zuus_base_attack`) and re-run** — the caster proc flash (Task 5) still marks the proc regardless.

- [ ] **Step 4: Update the spec-004 run ledger / mark spec-r11 verified**

Append a short PASS/adjust note (which skins survived frame review, any reverts) to the R11 spec file or a ledger entry alongside it, matching the spec-003/004 ledger discipline.

- [ ] **Step 5: Final commit (docs) + branch finish**

```bash
git add docs/superpowers/
git commit -m "docs(spec-r11): Phase B frame-verification ledger + verdict"
```

Then invoke `superpowers:finishing-a-development-branch` to decide merge/PR.

---

## Self-Review notes (coverage against spec)

- **Item 1 (hook travel invisible):** Tasks 1–2 (rope helper + both abilities). ✓
- **Item 2 (proc-only, cast-rolled, 20%/30% all-three):** Tasks 3–8 (pure roll, registry, engine wrapper+flash, ability wiring, pipeline consumer, KV+tooltips). ✓
- **Item 3 (thin frost/lightning skins — "Both"):** Task 9 (beefier skins) + Task 5 (caster proc flash), VM-gated in Task 10. ✓
- **Retire `all_proc_chance` + `rollElementalProcs`:** Task 7 (code) + Task 8 (KV). ✓
- **Showcase still lands frames:** `forceShowcaseProc` relocated + rolled at cast (Task 5); demo-arrow slowdown untouched. ✓
- **Type consistency:** `ArrowVisualRoll`, `winningBowVisual`, `rollArrowVisual`, `rollArrowVisualFor`, `arrowElementCharge.{set,get,clear}`, `spawnHookTravelRope` used with identical signatures across tasks. ✓
