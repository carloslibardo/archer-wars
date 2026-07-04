# Plan 3 — Panorama UI + deferred-gap close (2026-07-04)

Branch `plan3-panorama`. Builds the Panorama HUD the design spec scoped to
Phase 8, and closes the two gaps Plan 2 explicitly deferred as "Panorama /
Custom Game Settings concerns."

No builds were run on this machine (repo rule) — everything below is typed
against `@moddota/panorama-types@1.39.2` and `@moddota/dota-lua-types@4.38.2`
(both `npm pack`ed into a scratch dir and grepped line-by-line, per the same
discipline Plan 2 used) but is unverified by an actual `tsc`/`tstl` run until
CI executes. See "Runtime risks" below for the pieces most likely to need a
follow-up fix once CI/the Windows VM actually compile this.

## What shipped

### Panorama panels (`src/panorama/*.ts` + `content/panorama/{layout,styles}/custom_game/*`)

All five panels are plain Panorama scripts (XML layout + `.ts`→`.js` + `.css`
triples), **not** React/TSX — see "Design-fresh: no React/TSX" below for why
that deviates from the original brief. Each `.ts` file is wrapped in its own
IIFE so top-level names never collide; all five (plus `hud.ts`, now a tiny
bootstrap) are `<include>`d together into the single existing `hud.xml` /
`custom_ui_manifest.xml` `Hud` CustomUIElement — nothing new registered.

1. **`killboard.ts`** — always-visible leaderboard. Subscribes to
   `archer_wars_score`, sorts all valid players by kills descending,
   highlights the local player and the current leader, shows `kills / 20`
   per row, and the panel title tracks the leader's progress. Hero icons
   come from `Entities.GetUnitName()` (stable) rather than the engine's
   auto-assigned numeric `HeroID` (unpinned in `npc_heroes_custom.txt`, so
   unstable) — `HeroImage.heroname` takes the internal name string directly.
2. **`localHud.ts`** — local player's kills/20, current archer (display name
   mapped from the internal hero unit name), and a Locate cooldown bar/timer
   read via `Entities.GetAbilityByName(hero, "archer_locate")` +
   `Abilities.GetCooldownLength/GetCooldownTimeRemaining`.
3. **`endScreen.ts`** — winner banner. Detected from the engine's own state
   machine (`GameEvents.Subscribe("dota_game_state_change", ...)` matching
   `DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME`) + `Game.GetGameWinner()`,
   matched back to a player via `Players.GetTeam()` (FFA means team↔player is
   1:1 already). **No new server→client event was added for this** — Dota
   already transitions to `POST_GAME` when `GameRules:SetGameWinner()` runs
   (which `GameMode.onEntityKilled` already calls at 20 kills), confirmed via
   web search against community custom-game code, so the brief's suggested
   "add a `Send_ServerToAllClients` on win" edit turned out to be unnecessary
   — using the native state machine is simpler and carries less risk than a
   hand-added event.
4. **`shopPanel.ts`** — always-visible catalog of all 19 items (name + cost)
   mirrored from a *new* net table, `archer_wars_shop_catalog`, which
   `GameMode.publishShopCatalog()` populates once at game start straight from
   `lib/itemCatalog.ts#SHOP_ITEMS` (single source of truth — the panel never
   hand-duplicates the item list). Shows IN/OUT-of-zone status from
   `archer_wars_shop`, and each row has a Buy button that's only `enabled`
   while in-zone. Buying sends `archer_wars_shop_buy_request` to a new
   server handler (`systems/shopPurchase.ts`) that re-checks
   `shopEligibility.canPurchase` server-side (zone + gold) before spending
   gold and granting the item — the client-side `enabled` gate is UX only,
   never the actual authority.
5. **`heroPickHint.ts`** — small always-present-during-`HERO_SELECTION` label
   naming the 4 playable archers, plus a toast when the server force-swaps a
   disallowed pick (new `archer_wars_hero_pick_denied` server→player event,
   sent from `systems/heroPick.ts`). See "Design-fresh: hero-pick grid" for
   why this is a nudge, not a true grid restriction.

### Deferred-gap closes (server-side)

- **Gap 5 — shop-zone purchase enforcement**, two complementary pieces:
  - `systems/shopPurchaseGuard.ts` (new): listens to the engine's
    `dota_item_purchased` game event (fires after gold is already spent and
    the item already granted — there's no earlier hook to prevent a
    purchase outright) and, for any of the 19 catalog items *or a recipe
    piece of one* bought while the buyer is outside `ShopZone`, removes the
    item and refunds the gold. This is the backstop for Dota's own native
    shop UI. `lib/itemCatalog.ts#resolvePurchasedShopItem` (new, pure,
    unit-tested) maps a purchased internal name — final item or
    `item_recipe_*` piece — back to its catalog entry and the gold amount
    that specific purchase cost.
  - `systems/shopPurchase.ts` (new): the actual buy path for the custom shop
    panel described above — the primary way this build expects items to be
    bought, since the native Dota shop's item-buy flow can't easily be
    restricted to the center zone without shop-UI surgery this pass didn't
    attempt.
- **Gap 6 — hero-pick restriction UI**: `heroPickHint.ts`'s roster label +
  denial toast (above). `systems/heroPick.ts`'s existing force-swap
  enforcement is unchanged and remains the actual restriction.

### Shared-types refactor

`archer_wars_score` and `archer_wars_shop`'s `CustomNetTableDeclarations`
entries used to live in `src/vscripts/types.d.ts` and inline in
`systems/shopZone.ts` respectively — **invisible to the Panorama `tsc`
program**, since `src/panorama/tsconfig.json`'s `include` only pulls in
`src/panorama/**` + `src/common/**`, never `src/vscripts/**`. Moved both
(plus the new `archer_wars_shop_catalog`) into `src/common/netTables.d.ts`,
included by both tsconfigs — this is a real bugfix, not just tidying: without
it, every panorama file referencing these tables would fail to typecheck.
Same reasoning already applied to `src/common/events.d.ts` for the two new
custom game events.

## Design-fresh calls (flagged per instructions)

1. **No React/TSX.** The dispatch brief said "TSX Panorama UI," but this
   repo's actual scaffold (`dota-ts-addon-template`) wires plain
   XML-layout + `tsc`-compiled-JS + CSS triples — no React, no bundler, no
   `@moddota/react` (or similar) dependency anywhere in `package.json` or
   `src/panorama/tsconfig.json`. Introducing a whole new UI framework
   dependency mid-build, un-buildable-on-this-machine, felt like exactly the
   kind of scope/risk the "no invented APIs" rule is meant to prevent — so
   this build follows the template's existing, working pattern instead.
2. **No cross-file JS imports in Panorama scripts.** The existing `hud.ts`
   demo deliberately avoids `import`/`export` (uses only ambient ChromeOS/
   Panorama globals) — Panorama's `<scripts><include>` loads plain classic
   `<script>` tags into one shared JS global scope, not ES modules, so a
   `.ts` file with top-level `import`/`export` would compile to real ES
   module syntax `tsc` would happily emit but Panorama's classic-script
   loader can't parse. Consequence: the tiny 4-entry archer
   internal-name→display-name map is duplicated in `localHud.ts`,
   `killboard.ts`-adjacent (killboard doesn't need it — it uses
   `HeroImage.heroname` directly) and `heroPickHint.ts` rather than shared
   from one file. Each copy is commented back to
   `systems/heroPick.ts#ALLOWED_ARCHER_HEROES` as the source of truth.
3. **Hero-pick grid restriction is a nudge, not a hard UI block.** Real
   research (web search, since this isn't in either `.d.ts` package) turned
   up exactly one documented way to make Dota's *default* hero-selection
   grid show only your own heroes: a full custom Panorama+Lua hero-select
   screen replacing the native one (`SetCustomGameForceHero` to a
   placeholder + your own picker UI + suppress the default grid — see
   `Perryvw/CustomHeroSelection` on GitHub, a known community pattern from
   the same ModDota ecosystem this template comes from). That's a
   significant net-new feature (state-machine takeover, UI replacement,
   direct interaction with `HeroPick.ts`'s existing enforcement), well
   outside "keep panels small," unverifiable without the Windows VM, and
   explicitly scoped as a "later phase" concern by Plan 2's own
   `PLAN2-BUILD-TODO.md`. Shipped a lightweight, low-risk alternative
   instead (roster label + denial toast); flagged the real fix as a
   follow-up.
4. **Shop panel buys the final item directly, skipping Dota's native
   recipe→combine flow.** `ShopPurchase` sells the assembled item for its
   full `cost` in one step; `recipeCost` is shown nowhere in the panel and
   isn't charged separately by this path. `ShopPurchaseGuard`'s refund
   logic still fully understands recipe pieces (for the native-shop path).
5. **`ModifyGoldReason.PURCHASE_ITEM` / `.UNSPECIFIED`, not
   `EDOTA_ModifyGold_*`.** `src/vscripts/tsconfig.json` uses
   `@moddota/dota-lua-types/normalized`, which renames this enum's members
   to short forms (`enums-normalized.generated.d.ts`) — the long
   `EDOTA_ModifyGold_Reason` names in `enums.generated.d.ts` are a
   `@deprecated` compat alias in that build. Verified by reading both files
   side by side before using either.
6. **`DOTA_GameState.DOTA_GAMERULES_STATE_HERO_SELECTION` /
   `.DOTA_GAMERULES_STATE_POST_GAME` in Panorama code**, not raw numbers.
   `src/panorama/tsconfig.json`'s `"types": ["@moddota/panorama-types"]`
   resolves to that package's `index.d.ts` (no `normalized` variant
   requested, unlike vscripts), which pulls in the long-form
   `enums.generated.d.ts` — confirmed `DOTA_GameState` is a real ambient
   `declare enum` there, so the state constants are used by name rather than
   as unexplained magic numbers.

## Runtime risks (unverified by a real compile — check these first if CI is red)

- `ProgressBar`/`Button`/`HeroImage`/`DOTAItemImage` XML attribute spellings
  (`min`/`max`/`value`, `heroimagestyle`, `itemname`) match the `.d.ts`
  property names but weren't tested as XML *attribute* parsing (vs. JS
  property assignment) — Panorama usually accepts the same names in XML,
  but this is the least-verified corner.
- `ShopZone`'s `SHOP_ZONE_RADIUS`/trigger-name placeholders (pre-existing
  Plan 2 gap, unchanged here) mean `ShopPurchaseGuard`/`ShopPurchase`'s
  in-zone check is only as good as that placeholder until the real Hammer
  map trigger exists (Phase 7).
- CSS: `flow-children`, `overflow: squish scroll`, `text-overflow: ellipsis`
  are standard Panorama CSS properties per Valve's docs, but exact keyword
  spelling for `overflow`'s squish/scroll/clip combination wasn't
  cross-checked against a `.d.ts` (CSS isn't typed) — if the shop panel's
  item list doesn't scroll correctly, check this line first.
- The whole Panorama layer is otherwise only checked against the packaged
  `.d.ts` files, never rendered — first real signal will be `tsc --noEmit -p
  src/panorama/tsconfig.json` in CI, then actual visual QA on the Windows VM.

## Still needs the Windows VM

- Visual QA / actual layout of all 5 panels (positioning, overlap, whether
  the shop panel's scroll region behaves).
- Confirming `dota_item_purchased` actually fires with the expected
  `itemname`/`itemcost` shape in this engine build.
- A real custom hero-select screen, if the "nudge, not a hard block" call
  above turns out to be insufficient in practice.
