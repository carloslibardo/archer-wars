# Plan 2 — Full Playable Content (4 archers, kits, 19-item shop, comeback economy)

**Branch:** `plan2-content` (base: `main`, built on the merged Plan 1 core loop)
**Date:** 2026-07-04
**Status:** Content authored; awaiting CI (typecheck + tstl build + vitest) and, later, VM runtime verification.

Builds directly on `docs/research/original-dossier.md` (clean-room dossier)
and `docs/superpowers/specs/2026-07-04-archer-wars-remake-design.md` (design
spec). Full list of unverified-API assumptions and DESIGN-FRESH calls lives
in `PLAN2-BUILD-TODO.md` at the repo root — this file is the "what got built"
checklist.

## What was built

### 1. Four archers (hero KV overrides)
- [x] `game/scripts/npc/npc_heroes_custom.txt` rewritten for 4 archers:
      Assault (Windrunner), Sniper (Mirana), Shadow (Drow Ranger),
      Demolitionist (Clinkz). Shared stats: 480 HP / 100 mana / 290 MS /
      5 HP regen / 10 mana regen / 1-1 attack damage (skillshot-only).
- [x] Unified 6-slot ability layout across all 4 (Q/W/E/D/F/R) — see that
      file's header comment and `PLAN2-BUILD-TODO.md` §5 for the
      DESIGN-FRESH rationale reconciling the dossier's inconsistent
      per-archer slot numbering.

### 2. Hero-pick flow (forced-single-hero → 4-archer pick)
- [x] `GameMode.ts`: removed `SetCustomGameForceHero`, bumped
      `SetHeroSelectionTime` to 20s.
- [x] `systems/heroPick.ts`: server-side enforcement — force-swaps any
      hero pick outside the 4 allowed archer names back to a fallback
      archer via `PlayerResource.ReplaceHeroWith`.
- [ ] NOT done: restricting the hero-*selection screen* itself to only show
      the 4 archers (Panorama/Custom Game Settings concern, later phase).

### 3. Ability kits (`src/vscripts/abilities/`, 10 new files + `archer_arrow.ts` updated)
- [x] `archer_arrow` (existing, now routes through the shared item pipeline)
- [x] `archer_spread_shot` (Assault signature — 3-arrow cone)
- [x] `archer_sniper_shot` (Sniper signature — long range arrow)
- [x] `archer_hook` (Shadow signature — grapple pull, from-scratch reimplementation)
- [x] `archer_explosive_arrow` + `archer_detonate` (Demolitionist — plant charges, detonate)
- [x] `archer_locate` (shared — anti-hide radar reveal-all pulse)
- [x] `archer_fade` (shared — brief invisibility/dodge)
- [x] `archer_scout_bird` (shared, Assault/Sniper/Shadow — cloaked vision unit)
- [x] `archer_holy_arrow` (ult, Assault/Sniper/Demolitionist — Comet/flaming boulder AoE)
- [x] `archer_grapple_volley` (ult, Shadow only — DESIGN-FRESH 3-hook cone)

### 4. 19-item shop
- [x] `game/scripts/npc/npc_items_custom.txt` — all 19 items from the dossier
      table (Ward, Swap/Sacrificial/Burst/Pull/Vision Gems, Reinforced Bow,
      Lifesteal Mask, Marksman's Luck ×3 tiers, Dual Arrows, Mana Siphon,
      Astral Compass, Elven Boots, Eagle Eye, Welling Boots, Enchanted
      Boots, Phoenix Shortbow, Jötnar's Warbow, Raiju's Longbow) plus their
      5 recipe entries. The 3 cut items (Golem Belt Buckle, Nix Tome, Blade
      of Last Resort) are deliberately absent, matching the dossier.
- [x] `lib/itemCatalog.ts` — single-source-of-truth item metadata table,
      unit-tested against the "exactly 19" + "no cut items" claims.
- [x] `lib/arrowHitPipeline.ts` — centralized on-arrow-hit item resolution
      (crit, bonus damage, lifesteal, mana siphon, dual arrows, astral
      compass, elemental bow procs) shared by every basic arrow ability.
- [x] Active/intrinsic item TS classes (`src/vscripts/items/`, 10 files):
      Ward, Swap/Sacrificial/Burst/Pull/Vision Gem, Elven/Welling/Enchanted
      Boots, Eagle Eye.
- [x] Supporting modifiers (`src/vscripts/modifiers/`, 9 files): fade,
      grapple pull (shared by Hook/Grapple Volley/Pull Gem), blood shield,
      burst, boot bonus, eagle eye true sight, burning/frost/lightning
      arrow procs.
- [x] `game/scripts/npc/npc_units_custom.txt` (new) — `npc_archer_scout_bird`,
      the invisible vision-granting unit shared by Scout Bird ability + Ward item.
- [x] Confirmed (by grep) that `npc_items_custom.txt`/`npc_units_custom.txt`
      don't need an explicit `#base` include anywhere — matching how
      `npc_abilities_custom.txt`/`npc_heroes_custom.txt` are already
      auto-loaded by the engine's special-filename convention in this repo.

### 5. Center shop zone
- [x] `systems/shopZone.ts` — tracks players inside a (future) Hammer
      trigger brush named `archer_wars_shop_zone`, exposes state via a new
      `archer_wars_shop` net table (registered in `custom_net_tables.txt`).
- [x] `lib/shopEligibility.ts` — pure `canPurchase`/`denialReason` predicate
      (zone + gold check), unit-tested.
- [ ] NOT done: actually gating the buy-click UI on this state (Panorama
      shop panel, design spec Phase 8) and placing the physical trigger
      brush in the map (design spec Phase 7).

### 6. Comeback economy
- [x] `systems/comeback.ts` — 10s-tick system granting trailing players
      bonus XP via `PlayerResource`/`hero.AddExperience`.
- [x] `lib/comebackXp.ts` — pure, DESIGN-FRESH catch-up curve (dossier
      couldn't recover the original formula — unarchived patch history).
- [x] `GameMode.ts`: `mode.SetLoseGoldOnDeath(false)` — "no gold lost on
      death" (gold-tick-based passive income was already suppressed in
      Plan 1's `SetGoldTickTime(999)`).
- [x] `systems/deathDrops.ts` — Eagle Eye's "drops on death" clause, wired
      into `GameMode.onEntityKilled` (existing kill-scoring event handler).

### 7. Tests (vitest, matching `score.test.ts`'s pattern)
- [x] `lib/__tests__/itemCatalog.test.ts` — 19-item count, no cut items, uniqueness.
- [x] `lib/__tests__/shopEligibility.test.ts` — zone+gold purchase gating.
- [x] `lib/__tests__/comebackXp.test.ts` — catch-up curve shape/clamping.
- [x] `lib/__tests__/arrowHitCounters.test.ts` — every-Nth-hit trigger logic.
- [x] `lib/__tests__/explosiveCharges.test.ts` — plant/drain/cap lifecycle.

## What CI must still verify (see `PLAN2-BUILD-TODO.md` for full detail)

1. `bunx tsc --noEmit -p src/vscripts/tsconfig.json` — clean compile of all
   new files (abilities, items, modifiers, systems, lib).
2. `bun run build` (tstl) — Lua emitted for every new file, no transpile errors.
3. `bunx vitest run` — the 5 new test files pass (9 total incl. `score.test.ts`).
4. **Highest risk**: the `ModifierFunction` enum ↔ `GetModifier<Name>()`
   method-name pairing on 5 modifiers — wrong names won't fail tsc, only a
   real modifier-behavior check (in-game or against the installed
   `@moddota/dota-lua-types` package) will catch it.
5. Everything else listed in `PLAN2-BUILD-TODO.md` §3 (engine API names/
   signatures used but not compile-checked here).

## What the VM/Panorama phase (Plan 3) must still do

- Place the center shop zone trigger brush + spawn points in the Hammer map.
- Build the Panorama shop panel that reads `archer_wars_shop` net table +
  `lib/shopEligibility.ts`'s rules to gate purchases to the zone.
- Restrict (or at least curate) the hero-selection grid to the 4 archers.
- Balance pass on every dossier-sourced or DESIGN-FRESH number in this branch.
