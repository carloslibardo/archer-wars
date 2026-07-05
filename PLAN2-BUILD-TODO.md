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

## 2. Verified against `@moddota/dota-lua-types` 4.38.2

The engine API names/signatures below were cross-checked directly against
the package's `.d.ts` sources (not just compiled — read line-by-line) while
fixing the `tsc --noEmit` CI failures on this branch. Two real bugs were
found and fixed in the process (see the `ModifierFunction` subsection); the
column below is now a manual record for future changes to these files.

### `ModifierFunction` / `GetModifier*` method name pairing

Dota's engine calls `GetModifier<Name>()` by **exact string name** — there's
no reflection tying the `DeclareFunctions()` enum entry to the method, so a
wrong name means the modifier silently does nothing (no compile error, no
runtime error, just no effect). **Two of the five pairings written from
memory were wrong** and have been corrected:

| ModifierFunction | Method name (verified real) | Status |
|---|---|---|
| `MOVESPEED_BONUS_CONSTANT` | `GetModifierMoveSpeedBonus_Constant` | already correct |
| `HEALTH_BONUS` | `GetModifierHealthBonus` (no underscore before `Bonus`) | **was wrong** (`GetModifierHealth_Bonus`) — fixed in `modifier_archer_boot_bonus.ts` |
| `PHYSICAL_ARMOR_BONUS` | `GetModifierPhysicalArmorBonus` (no underscore before `Bonus`) | **was wrong** (`GetModifierPhysicalArmor_Bonus`) — fixed in `modifier_blood_shield.ts` and `modifier_lightning_arrow.ts` |
| `MOVESPEED_BONUS_PERCENTAGE` | `GetModifierMoveSpeedBonus_Percentage` | already correct |
| `MOVESPEED_ABSOLUTE` (`modifier_panic.ts`, pre-existing) | `GetModifierMoveSpeed_Absolute` | already correct |

These aren't type-checked against the enum by `tsc` (they're just regular
class methods) — the only way to catch a wrong name is manual cross-reference
against the type package's `Method Name:` doc comments (see
`ModifierFunction` in `enums-normalized.generated.d.ts`) or an in-game smoke
test. Any *new* stat-granting modifier added later must get the same manual
check — this class of bug will never surface as a build failure.

### Other call sites confirmed to match their real signatures

- `GameMode.ts`: `mode.SetLoseGoldOnDeath(enabled: boolean): void` — confirmed.
- `systems/heroPick.ts`: `NpcSpawnedEvent` (real event type for
  `"npc_spawned"`, confirmed in `events.generated.d.ts`);
  `PlayerResource.ReplaceHeroWith(playerId: PlayerID, heroClass: string, gold: number, xp: number)` — confirmed.
- `systems/comeback.ts`: `PlayerResource.IsValidPlayerID(n): n is PlayerID`,
  `PlayerResource.GetSelectedHeroEntity(playerId: PlayerID)` — confirmed;
  `hero.AddExperience(xp, reason, applyBotDifficultyScaling, incrementTotal, cloneCount)`
  actually takes **5** args, not 4 — fixed, and switched the reason from
  `ModifyXpReason.UNSPECIFIED` to the more semantically correct
  `ModifyXpReason.CATCH_UP` (a real enum member built for exactly this case).
  `MAX_PLAYER_SLOTS = 10` staying a local literal (rather than an engine
  constant) is confirmed to be the *right* call, not a gap: the package's
  only relevant global is `DOTA_MAX_PLAYERS = 64` (the engine-wide cap across
  all lobbies), which is not this FFA mode's actual 10-team slot count.
- `systems/deathDrops.ts`: `CreateItemOnPositionSync(location: Vector, item: CDOTA_Item | undefined): CDOTA_Item_Physical`,
  `unit.RemoveItem(item: CDOTA_Item): void`, `unit.FindItemInInventory(itemName: string): CDOTA_Item | undefined` — all confirmed.
- `lib/arrowHitPipeline.ts`: `unit.Heal(amount, inflictor: CDOTABaseAbility | undefined)`,
  `unit.SpendMana(manaSpent, ability: CDOTABaseAbility)`, `unit.GiveMana(mana)` — all confirmed.
  `GetSpecialValueFor(name): number` is declared once, on `CDOTABaseAbility`,
  and `CDOTA_Item extends CDOTABaseAbility` — confirmed items and abilities
  do share it.
- `abilities/archer_locate.ts`: `FIND_UNITS_EVERYWHERE = -1`,
  `AddFOWViewer(teamId: DOTATeam_t, location: Vector, radius: number, duration: number, obstructedVision: boolean): ViewerID` — confirmed.
- `abilities/archer_scout_bird.ts` / `items/item_archer_ward.ts`:
  `CreateUnitByName(unitName, location, findClearSpace, npcOwner: CBaseEntity | undefined, entityOwner: CBaseEntity | undefined, team: DOTATeam_t): CDOTA_BaseNPC`,
  `unit.SetDayTimeVisionRange(range)`/`SetNightTimeVisionRange(range)`,
  `unit.ForceKill(reincarnate: boolean)` — all confirmed exact matches.
- `items/item_swap_gem.ts` / `item_pull_gem.ts`:
  `this.GetCursorTarget(): CDOTA_BaseNPC | undefined` — confirmed (both
  call sites already nil-guard correctly).
- `modifiers/modifier_burning_arrow.ts`: `this.GetCaster()` on a modifier
  (`CDOTA_Buff`, which `BaseModifier` wraps) really does return
  `CDOTA_BaseNPC | undefined` (a *different*, non-optional `GetCaster()`
  exists on `CDOTABaseAbility` — easy to confuse the two). Added a
  nil-guard rather than assuming it's always set.

### `ModifierState.TRUE_SIGHT` does not exist — genuine engine gap, not a typo

`modifier_eagle_eye.ts` used `ModifierState.TRUE_SIGHT`, which isn't a real
member. Checked the full `ModifierState` enum in
`enums-normalized.generated.d.ts`: it has `PROVIDES_VISION` (bonus vision)
and `TRUESIGHT_IMMUNE` (immunity to *being* true-sighted), but **no member,
and no `GetModifier*` hook anywhere in the package, that grants a unit the
ability to see invisible units**. This isn't a per-unit Lua-scriptable state
in this engine version at all (true sight in real Dota is normally an
item/ability-level special flag resolved client/server-side outside the
modifier system). Fixed to grant `PROVIDES_VISION` only — the
true-sight-vs-invisibles half of "Eagle Eye" is a **runtime-only risk**
(see §3): it may need a different implementation approach entirely (e.g. an
ability-level KV flag) once this can be tested in-game.

### `systems/shopZone.ts` — trigger-touch events don't exist, rewritten to poll

Confirmed by grepping the whole type package: there is no
`TriggerStartTouchEvent`/`TriggerEndTouchEvent` type and no trigger-touch
game event of any name — trigger-brush touch callbacks are not a scriptable
surface in this engine version at all (the only trace of them was
`dota_ts_adapter.ts`'s own generic doc-comment example, not a real type).
Rewritten to poll every 0.25s via `FindUnitsInRadius` around the entity named
`archer_wars_shop_zone`'s origin, diffing the in-zone set tick-over-tick —
the same approach `systems/comeback.ts` already uses for its catch-up tick.
`SHOP_ZONE_RADIUS = 300` is a placeholder pending the actual trigger brush
dimensions from the Hammer map (design spec Phase 7, still not built) — the
Hammer map only needs to place an entity named `archer_wars_shop_zone`
somewhere near the map center now; it no longer needs Outputs wired to any
global function names.

## 3. Runtime-only risks (cannot be resolved by reading the type package)

Everything below is either KV/map-data (not covered by the TS type package
at all) or genuinely needs a running game to observe — no amount of grepping
`@moddota/dota-lua-types` resolves these:

- **Eagle Eye's true-sight-vs-invisibles half** (see §2 above) — only the
  bonus-vision half (`ModifierState.PROVIDES_VISION`) is implemented; there
  is no Lua-scriptable per-unit true-sight grant in this engine version.
  Needs an in-game test to confirm whether the "drops on death" + vision-only
  version is an acceptable v1 scope cut, or whether a KV-level special
  (checked directly on `npc_units_custom.txt`/`npc_abilities_custom.txt`,
  outside this repo's TS surface) is needed to actually detect invisible
  units/wards.
- **`systems/shopZone.ts`'s poll-based design** still needs the Hammer map
  (design spec Phase 7) to place an entity named `archer_wars_shop_zone` to set
  the *real* shop location. **No longer inert without it**: `resolveShopOrigin()`
  now falls back to map-center `(0,0)` and prints a one-time warning, so the zone
  is functional pre-Hammer (see the fallback in that file). Confirm the entity
  name matches whatever the Hammer map uses. `DEFAULT_SHOP_ZONE_RADIUS = 300` is
  still a placeholder (now a constructor-overridable default, not a hard-coded
  constant), pending the actual trigger brush dimensions.
- `npc_dota_thinker` as the `override_creature` base for
  `npc_archer_scout_bird` in `npc_units_custom.txt` — confirm this is a
  valid, spawnable invisible logic-unit base in this Dota version (KV data,
  not covered by the TS type package).
- Particle file paths reused from stock heroes (e.g.
  `clinkz_burning_army_explode.vpcf`, `wisp_overcharge_end.vpcf`,
  `mirana_spell_arrow.vpcf`) are best-effort guesses at real asset paths —
  cosmetic only (a wrong path just means no VFX, not a script error), but
  worth a pass once the VM can actually load the game and show console
  warnings for missing precache resources.

## 4. Architecture decision — RESOLVED

The 11 passive weapons_armor / artifact proc items (Reinforced Bow, Lifesteal
Mask, Marksman's Luck ×3, Dual Arrows, Mana Siphon, Astral Compass, the 3
elemental bows) have their behavior interpreted centrally by
`lib/arrowHitPipeline.ts` (reads each item's `AbilityValues` via
`GetSpecialValueFor` once `FindItemInInventory` confirms ownership) — keeping
behavior DRY instead of ~10 near-duplicate item classes.

Originally these were `"BaseClass" "item_datadriven"` with **no TS file**,
which left it unverified whether a zero-script `item_datadriven` item is even
instantiable. To remove that unknown without needing a live VM, they were
**converted to `item_lua`** + a trivial behaviourless `BaseItem` class each
(`src/vscripts/items/item_*.ts`, imported in `GameMode.ts`) — `item_lua` is
already proven by the 10 pre-existing item classes. Zero behaviour change: the
pipeline still resolves every proc. Recipe items (`item_recipe_*`) stay
`item_datadriven` (the standard, well-documented recipe pattern).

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
- **Raiju's Longbow's "+ speed arrow" proc half — IMPLEMENTED.** On a
  lightning proc the pipeline now grants a one-shot projectile-speed multiplier
  (`AbilityValues.arrow_speed_mult = 1.4`) via `lib/arrowSpeedBuff.ts`, consumed
  by the next arrow-firing ability's `OnSpellStart` (`archer_arrow`,
  `archer_spread_shot`, `archer_sniper_shot`, `archer_explosive_arrow`). Pure
  grant→consume→clear store is unit-tested (`arrowSpeedBuff.test.ts`). The
  armor-reduction debuff half (`modifier_lightning_arrow`) is unchanged.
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
