# R10 Feedback Batch Implementation Plan

> **For agentic workers:** each task is dispatched to a fresh sonnet executor; a reviewer agent gates the combined diff. Executors: implement + run LOCAL checks only (`bunx tsc --noEmit -p src/vscripts`, `bunx vitest run`, `bun run build`). Do NOT commit, do NOT deploy, do NOT touch git state.

**Goal:** Controllable flying scout hawk (few seconds); make Shadow's Hook/Volley useful (damage + arrival stun); make skill progression felt (XP bump + log); hard movement leash at map boundaries.

**Spec:** `docs/superpowers/specs/2026-07-08-r10-feedback-batch-design.md` — acceptance criteria live there, read it first.

**Architecture:** four independent tasks with **disjoint file ownership** so they run in parallel with no merge conflict. No panorama changes → deploy is `sync-mac.sh` only.

## Global constraints

- Loc `game/resource/addon_*.txt`: UTF-8 with a SINGLE BOM; en/pt-BR token sets must mirror exactly (`tests/localization.test.ts`).
- Match existing code style / comment density (each edited file already has a house style — follow it).
- Server-only guards: gameplay mutations run under `if (!IsServer()) return;` where the surrounding code does.
- Dota Lua API notes: `SetControllableByPlayer(playerId, trueControl)` and `SetOwner(unit)` are on `CDOTA_BaseNPC`. Stun via a Lua modifier's `CheckState` `{ [ModifierState.STUNNED]: true }`. `ApplyDamage({ victim, attacker, damage, damage_type, ability })` for hook damage.

## Cross-task interface contract (READ — tasks depend on these exact names)

- **Exec-A** (KV/loc) DEFINES, in `npc_abilities_custom.txt`, these `AbilityValues` that **Exec-B** reads via `GetSpecialValueFor`:
  - `archer_hook`: `damage = "80 120 160 200"`, `stun_duration = "0.6"`.
  - `archer_grapple_volley`: `damage = "100"`, `stun_duration = "0.8"`.
- **Exec-B** creates modifier `modifier_grapple_stun` (new file) and passes `stunDuration` into `modifier_grapple_pull` creation params (see Task B).
- **Exec-A** sets the scout unit to `MOVE_FLY` / `MovementSpeed 350`; **Exec-C** calls `SetControllableByPlayer` + `SetOwner` and lowers duration handling. Duration value `8` is set by **Exec-A** in `npc_abilities_custom.txt` (`archer_scout_bird` AbilityValues `duration`); Exec-C just reads it.
- **Exec-D** adds `MAX_PLAY_RADIUS` + `clampToArena` to `arenaManifest.ts` and owns `GameMode.ts` entirely (both the XP bump for Item 3 AND the MapBounds wiring for Item 4).

---

### Task A — KV + loc data (Items 1, 2 data)

**Owns (no other task touches these):**
- `game/scripts/npc/npc_units_custom.txt`
- `game/scripts/npc/npc_abilities_custom.txt`
- `game/resource/addon_english.txt`
- `game/resource/addon_brazilian.txt`

**Steps:**
1. `npc_archer_scout_bird` unit block: change `"MovementCapabilities"` from `"DOTA_UNIT_CAP_MOVE_NONE"` to `"DOTA_UNIT_CAP_MOVE_FLY"`; change `"MovementSpeed" "0"` → `"350"`; add `"VisionDaytimeRange" "900"` and `"VisionNighttimeRange" "900"`. Update the block comment: owner-controllable cloaked scout, 8s.
2. `archer_scout_bird` ability: change `AbilityValues` `"duration" "20"` → `"8"`. Keep `vision_radius 900`. Optionally raise `AbilityCooldown` is NOT required — leave `45`.
3. `archer_hook` ability `AbilityValues`: add `"damage" "80 120 160 200"` and `"stun_duration" "0.6"` (keep existing speed/range/pull_duration).
4. `archer_grapple_volley` ability `AbilityValues`: add `"damage" "100"` and `"stun_duration" "0.8"`.
5. Loc — BOTH `addon_english.txt` and `addon_brazilian.txt` (edit in place, do not re-encode; keep the single leading BOM):
   - Rewrite `"DOTA_Tooltip_ability_archer_scout_bird_Description"`:
     - en: `"Summon a cloaked scout hawk you can fly around for 8 seconds, revealing the area. Invisible to enemies."`
     - pt-BR: `"Invoca um falcão batedor camuflado que você controla por 8 segundos, revelando a área. Invisível para os inimigos."`
   - Do NOT add any new value-label tokens for `damage`/`stun_duration` (the tooltip test only validates tokens that exist; leaving them out is correct and keeps en/pt-BR mirrored).
6. Verify: `bunx vitest run tests/localization.test.ts` green (single-BOM + mirror + value-label), then full `bunx vitest run` green.

### Task B — Grapple logic: damage + arrival stun (Item 2)

**Owns:**
- `src/vscripts/modifiers/modifier_grapple_pull.ts`
- `src/vscripts/modifiers/modifier_grapple_stun.ts` (CREATE)
- `src/vscripts/abilities/archer_hook.ts`
- `src/vscripts/abilities/archer_grapple_volley.ts`

**Steps:**
1. CREATE `modifier_grapple_stun.ts` — a minimal duration stun:
```ts
import { BaseModifier, registerModifier } from "../lib/dota_ts_adapter";

/** Brief stun applied at the end of a grapple pull so the caster can follow up. */
@registerModifier()
export class modifier_grapple_stun extends BaseModifier {
    IsHidden(): boolean {
        return false;
    }
    IsPurgable(): boolean {
        return true;
    }
    IsStunDebuff(): boolean {
        return true;
    }
    CheckState(): Partial<Record<ModifierState, boolean>> {
        return { [ModifierState.STUNNED]: true };
    }
    GetEffectName(): string {
        return "particles/generic_gameplay/generic_stunned.vpcf";
    }
    GetEffectAttachType(): ParticleAttachment {
        return ParticleAttachment.OVERHEAD_FOLLOW_ORIGIN;
    }
}
```
2. `modifier_grapple_pull.ts`:
   - Extend `OnCreated` params type to include `stunDuration: number`; store `this.stunDuration = params.stunDuration` (add a `private stunDuration = 0;` field).
   - Add a `private arrived = false;` flag. In `UpdateHorizontalMotion`, on BOTH natural-end paths (`now >= this.endTime` and `toAnchor.Length() < 40`), set `this.arrived = true;` before `this.Destroy()`.
   - In `OnDestroy` (already server-guarded), AFTER `RemoveHorizontalMotionController`, add: if `this.arrived && this.stunDuration > 0`, apply the stun to the parent using the modifier's caster:
```ts
if (this.arrived && this.stunDuration > 0) {
    this.GetParent().AddNewModifier(this.GetCaster(), this.GetAbility(), "modifier_grapple_stun", {
        duration: this.stunDuration,
    });
}
```
   - `OnHorizontalMotionInterrupted` stays `this.Destroy()` — it leaves `arrived=false`, so an interrupted/purged pull does NOT stun (spec fairness requirement).
   - Add `import "./modifier_grapple_stun";` at the top so the stun modifier is registered/bundled.
3. `archer_hook.ts` `OnProjectileHit`: before/after adding the pull modifier, deal damage and pass `stunDuration`:
```ts
ApplyDamage({
    victim: target,
    attacker: caster,
    damage: this.GetSpecialValueFor("damage"),
    damage_type: DamageTypes.MAGICAL,
    ability: this,
});
target.AddNewModifier(caster, this, "modifier_grapple_pull", {
    anchorX: anchor.x,
    anchorY: anchor.y,
    anchorZ: anchor.z,
    duration: this.GetSpecialValueFor("pull_duration"),
    stunDuration: this.GetSpecialValueFor("stun_duration"),
});
```
4. `archer_grapple_volley.ts` `OnProjectileHit`: identical change (`damage` + `stunDuration` from its own AbilityValues).
5. Verify: `bunx tsc --noEmit -p src/vscripts` clean; `bunx vitest run` green; `bun run build` clean.

### Task C — Scout bird controllable + flying (Item 1 logic)

**Owns:**
- `src/vscripts/abilities/archer_scout_bird.ts`

**Steps:**
1. In `OnSpellStart`, after `CreateUnitByName(...)` succeeds (`if (bird)` block), grant the owner control and ownership so they can fly it:
```ts
const owner = caster.GetPlayerOwner();
if (owner) {
    const playerId = owner.GetPlayerID();
    bird.SetControllableByPlayer(playerId, true);
    bird.SetOwner(caster);
}
```
   Keep the existing `AddNewModifier(... "modifier_archer_fade" ...)`, `SetDay/NightTimeVisionRange(visionRadius)`, and the expiry `Timers.CreateTimer(duration, ...)` — `duration` now reads `8` from KV (Exec-A). Update the class doc comment: the bird is now an owner-flown cloaked scout for a few seconds (drop the "v1 keeps the bird stationary" paragraph, replace with the new behavior).
2. Verify: `bunx tsc --noEmit -p src/vscripts` clean; `bunx vitest run` green; `bun run build` clean.

### Task D — Map boundary leash + XP bump (Items 3 & 4)

**Owns:**
- `src/vscripts/lib/arenaManifest.ts`
- `src/vscripts/systems/mapBounds.ts` (CREATE)
- `src/vscripts/systems/__tests__/mapBounds.test.ts` (CREATE)
- `src/vscripts/GameMode.ts`

**Steps:**
1. `arenaManifest.ts`: after the `ARENA` object, add:
```ts
/** Hard movement leash radius: the field edge, just inside the rim wall.
 * Players walking past this camp the void (2026-07-08 playtest glitch). */
export const MAX_PLAY_RADIUS = ARENA.rim.inner;

/** Pure clamp: if `p` is beyond MAX_PLAY_RADIUS, returns the nearest point on
 * the boundary circle; else returns `p` unchanged. `clamped` flags whether it moved. */
export function clampToArena(p: Vec2): { x: number; y: number; clamped: boolean } {
  const r = distFromCenter(p);
  if (r <= MAX_PLAY_RADIUS || r === 0) return { x: p[0], y: p[1], clamped: false };
  const scale = MAX_PLAY_RADIUS / r;
  return {
    x: ARENA.center[0] + (p[0] - ARENA.center[0]) * scale,
    y: ARENA.center[1] + (p[1] - ARENA.center[1]) * scale,
    clamped: true,
  };
}
```
2. CREATE `systems/__tests__/mapBounds.test.ts` (pure geometry, Mac-runnable):
```ts
import { describe, expect, it } from "vitest";
import { MAX_PLAY_RADIUS, clampToArena } from "../../lib/arenaManifest";

describe("clampToArena", () => {
    it("leaves in-bounds points untouched", () => {
        const r = clampToArena([100, 200]);
        expect(r.clamped).toBe(false);
        expect(r.x).toBe(100);
        expect(r.y).toBe(200);
    });
    it("pulls an out-of-bounds point onto the boundary circle", () => {
        const r = clampToArena([MAX_PLAY_RADIUS + 2000, 0]);
        expect(r.clamped).toBe(true);
        expect(Math.round(r.x)).toBe(MAX_PLAY_RADIUS);
        expect(Math.round(r.y)).toBe(0);
    });
    it("preserves direction when clamping a diagonal point", () => {
        const r = clampToArena([9000, 9000]);
        expect(r.clamped).toBe(true);
        expect(Math.round(Math.sqrt(r.x * r.x + r.y * r.y))).toBe(MAX_PLAY_RADIUS);
        expect(Math.round(r.x)).toBe(Math.round(r.y)); // 45° preserved
    });
});
```
3. CREATE `systems/mapBounds.ts`:
```ts
import { MAX_PLAY_RADIUS, clampToArena } from "../lib/arenaManifest";

/**
 * Hard movement leash. The arena's blocking rim lives only in the generated
 * mesh; the live surface is effectively open and only the camera is clamped
 * (2026-07-07). Players walked out to the void edge to camp safely
 * (2026-07-08 playtest). This think snaps any hero past MAX_PLAY_RADIUS back
 * onto the boundary circle — engine-side, independent of GridNav.
 */
const TICK = 0.25;
const MAX_PLAYER_SLOTS = 24;

export class MapBounds {
    constructor() {
        if (!IsServer()) return;
        Timers.CreateTimer(TICK, () => this.tick());
    }

    private tick(): number {
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            const hero = PlayerResource.GetSelectedHeroEntity(playerId);
            if (!hero || hero.IsNull() || !hero.IsAlive()) continue;
            const origin = hero.GetAbsOrigin();
            const clamp = clampToArena([origin.x, origin.y]);
            if (!clamp.clamped) continue;
            hero.Stop();
            FindClearSpaceForUnit(hero, GetGroundPosition(Vector(clamp.x, clamp.y, 0), hero), true);
        }
        return TICK;
    }
}
```
4. `GameMode.ts`:
   - Item 4 wiring: add `import { MapBounds } from "./systems/mapBounds";` and instantiate it where the other systems are constructed (e.g. a `private mapBounds = new MapBounds();` field, or `new MapBounds()` in the same block that starts SpawnPositions/AutoLevel). Match the surrounding construction style.
   - Item 3 XP: change `const KILL_BOUNTY_XP = 120;` → `160`.
   - (Instrumentation for Item 3 lives in `AutoLevel.apply`, but `autoLevel.ts` is NOT owned by this task — SKIP the log to keep ownership clean; the XP bump alone satisfies the acceptance "progression felt". Note this deviation in your report.)
5. Verify: `bunx tsc --noEmit -p src/vscripts` clean; `bunx vitest run` (incl. new mapBounds test) green; `bun run build` clean.

---

### Review gate (reviewer agent, after A–D land)

Full-diff review vs the spec:
- **Task B lifecycle:** confirm stun fires ONLY on natural arrival/timeout (`arrived=true`), never on `OnHorizontalMotionInterrupted`; no double-`Destroy` recursion; `modifier_grapple_stun` registered via the `import`. `ApplyDamage` uses `DamageTypes.MAGICAL` and the ability handle.
- **Task A loc:** `git diff` shows text-only; single BOM preserved; `bunx vitest run tests/localization.test.ts` green; new AbilityValues have NO orphan value-label tokens.
- **Task C:** `GetPlayerOwner()` null-guarded; fade + vision + expiry timer intact.
- **Task D:** `clampToArena` direction-preserving; think returns `TICK` to re-arm; heroes-only; XP constant is 160.
- No fullscreen-hittest panels (none touched); no committed scratch files (`git status`).

### Orchestrator wrap-up (NOT executors)

`bunx tsc --noEmit -p src/vscripts` + `bunx vitest run` + `bun run build` (final gate) → `scripts/sync-mac.sh` (lua/KV/loc live-read; NO panorama compile needed this batch) → commit + push → tell Carlos retest steps.
