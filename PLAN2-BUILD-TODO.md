# PLAN2-BUILD-TODO — verification steps NOT run on the scaffolding machine

Plan 2 (4 archers, ability kits, 19-item shop, comeback economy, center shop
zone) was written on `plan2-content` without running any installs or builds
(per repo rule: no local Mac builds — see also `BUILD-TODO.md` from Plan 1,
which still applies). Everything below must be run on CI (GitHub Actions) or
the Windows GPU VM before this is trusted to compile or work in-game.

## 1. Run the standard verification sequence first

```bash
bun install --frozen-lockfile
bunx tsc --noEmit -p src/vscripts/tsconfig.json
bunx tsc --noEmit -p src/panorama/tsconfig.json
bun run build
bunx vitest run
```

Expected: `tsc --noEmit` clean, `bun run build` emits `.lua` for every new
ability/item/modifier/system file, and vitest passes **5 new test files**
(`itemCatalog`, `shopEligibility`, `comebackXp`, `arrowHitCounters`,
`explosiveCharges`) on top of the existing `score.test.ts` — 4 test files → 9.

## 2. Highest-risk item: `ModifierFunction` / `GetModifier*` method name pairing

Every stat-granting modifier (`modifier_archer_boot_bonus`,
`modifier_blood_shield`, `modifier_burst`, `modifier_frost_arrow`,
`modifier_lightning_arrow`) declares a `ModifierFunction` enum value in
`DeclareFunctions()` and implements a matching `GetModifier<Name>()` method.
Dota's engine calls that method by **exact string name** — there's no
reflection tying the enum to the method, so a wrong name means the modifier
silently does nothing (no compile error, no runtime error, just no effect).

This repo's own `modifier_panic.ts` confirms one real pairing:
`ModifierFunction.MOVESPEED_ABSOLUTE` ↔ `GetModifierMoveSpeed_Absolute()`
(underscore only before the final segment). All 5 new modifiers were written
to match that exact convention:

| ModifierFunction | Method name used |
|---|---|
| `MOVESPEED_BONUS_CONSTANT` | `GetModifierMoveSpeedBonus_Constant` |
| `HEALTH_BONUS` | `GetModifierHealth_Bonus` |
| `PHYSICAL_ARMOR_BONUS` | `GetModifierPhysicalArmor_Bonus` |
| `MOVESPEED_BONUS_PERCENTAGE` | `GetModifierMoveSpeedBonus_Percentage` |

**Before trusting these work**, grep `node_modules/@moddota/dota-lua-types`
for the real `ModifierFunction` enum and cross-check each method name against
either the type declarations or a real Valve base-ability script that uses
the same enum value. If tsc doesn't catch a mismatch (it likely won't — these
methods aren't type-checked against the enum, they're just regular class
methods), the only way to catch a wrong name is manual cross-reference or an
in-game smoke test (cast the item/ability, confirm the stat actually changed).

## 3. Other unverified API names/signatures (grep confirmed no local check was possible)

Every one of these was chosen from memory of common ModDota/Source2 Dota
patterns and is plausible, but **not** confirmed by an actual compile:

- `GameMode.ts`: `mode.SetLoseGoldOnDeath(false)` — verify this method exists
  on the game-mode entity and does what the name implies (no gold lost on
  hero death, matching the dossier).
- `systems/heroPick.ts`: `NpcSpawnedEvent` type for the `"npc_spawned"` event
  (guessed from the `EntityKilledEvent`/`"entity_killed"` naming pattern
  already confirmed in `GameMode.ts`); `PlayerResource.ReplaceHeroWith(playerId,
  heroName, gold, xp)` — confirm this is the correct way to force-swap a
  player's hero after an invalid pick.
- `systems/shopZone.ts`: `TriggerEndTouchEvent` (the *start*-touch sibling,
  `TriggerStartTouchEvent`, is confirmed by `lib/dota_ts_adapter.ts`'s own
  doc comment); the `event.entindex_other` field name on both touch events.
  Also: the Hammer trigger brush that will eventually exist at the map center
  (design spec Phase 7, not built yet) must have its Outputs wired to call
  the exact global function names `ShopZone_OnStartTouch` /
  `ShopZone_OnEndTouch` — these are registered via `registerEntityFunction`
  in that file and are NOT auto-discovered by the engine.
- `systems/comeback.ts`: `PlayerResource.IsValidPlayerID`,
  `PlayerResource.GetSelectedHeroEntity`, `hero.AddExperience(xp, reason,
  showLog, sendLog)`, and the `ModifyXpReason.UNSPECIFIED` enum member name.
  Also deliberately hardcodes `MAX_PLAYER_SLOTS = 10` (matching the existing
  10-team FFA in `GameMode.ts`) instead of an engine constant whose exact
  name (`DOTA_MAX_PLAYERS`? `DOTA_MAX_TEAM_PLAYERS`?) wasn't confirmed.
- `systems/deathDrops.ts`: `CreateItemOnPositionSync(location, item)`,
  `unit.RemoveItem(item)`, `unit.FindItemInInventory(name)`.
- `lib/arrowHitPipeline.ts`: `unit.FindItemInInventory(name)` (same as
  above), `unit.Heal(amount, ability)`, `unit.SpendMana(amount, ability)`,
  `unit.GiveMana(amount)`, and — importantly — that `CDOTA_Item_Lua` exposes
  `GetSpecialValueFor(key)` the same way `CDOTA_Ability_Lua` does (items and
  abilities share a base class in the real engine, so this is medium-high
  confidence, but every `item_datadriven` item's actual gameplay effect
  depends on this working).
- `abilities/archer_locate.ts`: `FIND_UNITS_EVERYWHERE` constant,
  `AddFOWViewer(team, location, radius, duration, bool)` signature — this is
  the entire mechanism behind the "Locate" anti-hide ability, so if the
  signature is wrong this ability does nothing in-game.
- `abilities/archer_scout_bird.ts` / `items/item_archer_ward.ts`:
  `CreateUnitByName(name, location, findClearSpace, hero, playerOwner, team)`
  signature, `unit.SetDayTimeVisionRange`/`SetNightTimeVisionRange`,
  `unit.ForceKill(bool)`. Also `npc_dota_thinker` as the `override_creature`
  base for `npc_archer_scout_bird` in `npc_units_custom.txt` — confirm this
  is a valid, spawnable invisible logic-unit base in this Dota version.
- `items/item_swap_gem.ts` / `item_pull_gem.ts`: `this.GetCursorTarget()` for
  unit-target items.
- Particle file paths reused from stock heroes (e.g.
  `clinkz_burning_army_explode.vpcf`, `wisp_overcharge_end.vpcf`,
  `mirana_spell_arrow.vpcf`) are best-effort guesses at real asset paths —
  cosmetic only (a wrong path just means no VFX, not a script error), but
  worth a pass once the VM can actually load the game and show console
  warnings for missing precache resources.

## 4. Architecture decision worth double-checking

Most weapons_armor-tab passive items (Reinforced Bow, Lifesteal Mask,
Marksman's Luck ×3, Dual Arrows, Mana Siphon, Astral Compass, the 3 elemental
bows) are declared `"BaseClass" "item_datadriven"` in
`npc_items_custom.txt` with **no TypeScript file** — their entire behavior is
interpreted by `lib/arrowHitPipeline.ts` reading each item's own
`AbilityValues` via `GetSpecialValueFor` once `FindItemInInventory` confirms
the caster holds it. This keeps behavior centralized and DRY (see that
file's header comment) instead of ~10 near-duplicate item TS classes, but it
means **these items do nothing on their own** — if `item_datadriven` turns
out not to be a valid `BaseClass` for a custom item with zero script, these
items would need to become `item_lua` + a trivial TS class instead (still
fine, no logic changes needed, just a KV + import tweak).

## 5. Design-fresh calls made (documented in-code, listed here for a single scan)

- **Unified 6-slot ability layout across all 4 archers** (Q arrow / W
  signature arrow / E Locate / D Fade / F Scout Bird-or-Detonate / R
  Holy Arrow-or-Grapple Volley) — the dossier's per-archer table uses
  inconsistent/incomplete slot numbers across the 4 archers (Sniper's
  signature ability sits at "Ability1/2", Assault/Shadow's at "Ability3");
  this remake picks one consistent scheme instead of replicating ambiguous
  internal slot numbers. See `npc_heroes_custom.txt`'s header comment.
- **Scout Bird as a shared, stationary, invisible vision unit** rather than
  the WC3 Falcon's moving companion-with-death-backlash — matches the design
  spec's "no custom model work in v1" principle. Demolitionist gets Detonate
  in this slot instead of Scout Bird, to keep its Explosive-Arrow/Detonate
  pairing intact.
- **Shadow's ultimate ("Grapple Volley")** is entirely new — the dossier
  explicitly flags Shadow's kit as having no traceable WC3 ultimate ancestor.
- **Raiju's Longbow's "+ speed arrow" proc half is not implemented** — only
  the armor-reduction debuff is. Flagged inline in
  `lib/arrowHitPipeline.ts` and `modifiers/modifier_lightning_arrow.ts`.
- **Sniper's "accelerating arrow" WC3 lineage mechanic is simplified** to a
  fixed high-speed, long-range, high-damage arrow (`archer_sniper_shot.ts`).
- **Comeback XP curve** (`lib/comebackXp.ts`) is entirely DESIGN-FRESH — the
  dossier couldn't recover an exact formula (unarchived patch history).
- **Center shop zone enforcement is partial**: `systems/shopZone.ts` tracks
  who's standing in the zone and exposes it via a net table, but does not
  itself block purchases from elsewhere — that's a Panorama shop-panel
  concern (design spec Phase 8). `lib/shopEligibility.ts` provides the pure
  predicate that panel should call.
- **Hero-pick restriction is enforcement-only, not UI-restriction**:
  `systems/heroPick.ts` force-swaps a disallowed hero pick after the fact;
  it does not hide other heroes from the selection screen (a Panorama/Custom
  Game Settings concern for a later phase).

## 6. Things intentionally out of scope for this branch

- The Hammer map itself (shop-zone trigger brush, spawn points) — design
  spec Phase 7, needs the Windows VM.
- Panorama UI for the shop panel, hero-pick grid restriction, killboard/HUD —
  design spec Phase 8.
- Balance passes — design spec Phase 9 (numbers here are dossier-sourced
  where available, otherwise directional placeholders).
