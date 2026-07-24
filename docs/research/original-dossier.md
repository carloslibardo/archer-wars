# Original Archer Wars — Research Dossier

Recovered public data about the original Dota 2 custom game **"Archer Wars"** (Steam Workshop id `358561265`, by Viggzta + Druffe, published 9 Feb 2015, last updated 1 Mar 2016, removed from the Workshop by Valve/Steam Community moderation as of the 2025 Wayback snapshots) and its Warcraft III predecessor **"Archer Wars: Legacy"** (by cleeezzz, first Epic War upload 1 May 2010).

**Clean-room notice:** every fact below is a name, rule, number, or description recovered from public archives. No JASS/Lua code or game assets are reproduced here as reusable material — this file exists to inform an independent, from-scratch reimplementation.

**Sources used** (raw captures in `docs/research/raw/`):
- `[wiki]` — `docs/research/archer-wars-wikitext.json` (Dota 2 Custom Games Fandom wiki, MediaWiki API `action=parse`)
- `[workshop 2015]` — `docs/research/archer-wars-workshop-2016.html` (Wayback snapshot `20151218045404`, captured pre-existing)
- `[workshop 2025]` — `docs/research/raw/workshop-20250820064530.html` (Wayback snapshot `20250820064530`, latest surviving snapshot of the Steam Workshop page, still showing full content pre-removal-lock)
- `[screenshot <id>]` — `docs/research/raw/screenshots/<id>.jpg`, the item's actual preview images pulled through Wayback's `im_` image proxy from the 2025 snapshot
- `[github rmwxiong@142d1d98]` — `https://github.com/rmwxiong/Dota-2-Archer-Wars` (public GitHub mirror of the addon's own KV/localization/script tree, committed 14–24 Jun 2015 — an early development snapshot, ~4 months into the mod's Feb2015–Mar2016 life). Only names/numbers/descriptions were extracted into this dossier; no code or binary assets from that mirror are committed to this repo.
- `[epicwar]` — https://www.epicwar.com/maps/132484/ ("Archer Wars: Legacy 1.3e", submitted to Epic War 1 May 2010, 10,708 downloads at time of Epic War's most recent metadata)
- `[wc3 wts]` / `[wc3 w3u]` / `[wc3 w3a]` / `[wc3 w3t]` / `[wc3 w3i]` — extracted from `docs/research/raw/archer-wars-legacy.w3x` (v1.3e), see Task 2 methodology note at the bottom
- `[comment]` — Steam Workshop item comments / discussion thread, captured in the 2025 Wayback snapshot
- `[video]` — YouTube search result (title/date only; video content itself could not be fetched)

> **Note on `docs/research/raw/`:** the raw third-party archives (the original
> `.w3x`, Workshop screenshots, and archived HTML captures) are kept locally and
> are intentionally **not** committed to the public repository for copyright
> reasons. The cited facts above remain fully attributed to their sources; only
> the raw captures themselves are omitted.

---

## Archers

### Dota 2 "Archer Wars" (final/shipped roster — 4 archers, FFA, 10 players)

The 2015-06 GitHub source mirror `[github rmwxiong]` gives the authoritative internal roster. All 4 archers share **identical base stats**: 480 HP, 100 mana, 290 movement speed, 5 HP regen, 10 mana regen, and (per the store description `[workshop]`) near-zero right-click damage — this is a skillshot-only game, matching the plan's existing `AttackDamageMin/Max` = 0 design.

| Archer (internal id) | Base hero model override | Unique kit slot(s) |
|---|---|---|
| **Assault** | `npc_dota_hero_windrunner` | Ability3 = Spread Shot (3-arrow frontal cone) |
| **Sniper** | `npc_dota_hero_mirana` | Ability1/2 = Sniper Arrow (long range, "enchanted materials, northern archers" lore); Ability3 = Summon Hawk, a scouting companion named **Ayden** |
| **Shadow** | `npc_dota_hero_drow_ranger` | Ability3 = a literal repurposing of Pudge's Meat Hook (`ability_datadriven`, texture `pudge_meat_hook`, sound bank `Hero_Pudge`) — a point-target grapple/pull, not a damage nuke |
| **Demolitionist** | `npc_dota_hero_clinkz` | Ability1/2 = Explosive Arrow; Ability3 = Detonate (all previously-fired arrows explode for AoE) |

`[github rmwxiong]`

Shared kit (Ability4/5/6 on every archer that has the slot):
- **Fade** (Ability4, all 4 archers): 0.75s invisibility, 15s cooldown — "allowing her to dodge arrows... will still take damage if revealed with a gem." `[github rmwxiong]`
- **Locate** / "Locate Enemy" (Ability5, all 4 archers): 100 mana, 0.5s cooldown-gate, reveals all enemies for a short duration — this is the wiki's "ability that recharges every 10 seconds or so that briefly shows the location of everyone" `[wiki]`. (Numeric cooldown in the Jun-2015 source doesn't match the wiki's "10 seconds" claim exactly — likely tuned in a later patch; see Unknowns.)
- **Holy Arrow** / "COMET ARROW" (Ability6, on Assault/Sniper/Demolitionist but **not** Shadow): 750/1250 damage across 2 levels, 60s cooldown, range 2000/3000 — this is the wiki's "powerful flaming boulder" `[wiki]`, confirmed visually in `[screenshot 525015673145680428]`/`[screenshot 525015673145681386]` (a burning boulder impact, HUD ability icon in the `R` slot, labeled "Double Shot: 1 / Starfall: 0" item-proc counters top-left).
- **Take Aim** (Sniper only, per source, though localized identically to Mirana's real talent name): passive that boosts normal-arrow speed/range while standing still, buff lost on moving.

**Screenshot-observed discrepancy (unresolved):** the HUD screenshot labeled "SNIPER" (`[screenshot 525015673145679471]`) shows a character model resembling Crystal Maiden's portrait art mounted near a lion-like creature, not Mirana's default appearance — this may be a later cosmetic/portrait override not present in the Jun-2015 source, or an artifact of a custom mount unit. Flagged as `DESIGN-FRESH` — not load-bearing for the remake, just noted for completeness.

**Comment evidence of further evolution:** a Steam comment reads *"Change the models into either drow rangers or windrunners"* `[comment]` — since Assault already = Windrunner and Shadow already = Drow Ranger, this confirms players wanted Sniper/Demolitionist's placeholder Mirana/Clinkz models swapped too, i.e. the shipped visual identity was still being iterated on.

### WC3 "Archer Wars: Legacy" predecessor — 6 archer classes (up to 12 players)

Recovered directly from the map's own object-data files `[wc3 w3u]` `[wc3 w3a]`:

- **Assault** (model `SylvanusWindrunner.mdl`) — Shoot Arrow (200→400 dmg, 1000→3000 range, 2.25s→1.5s CD across 4 levels), Spread Shot (3 arrows, 150→350 dmg each), Holy Arrow (450→750 dmg + 100→400 shockwave dmg + burn DoT + 200→500 self-heal, 100s→85s CD), Meld (Fade equivalent, gated behind kill-rank), Assault Mastery (passive CD reduction on Spread Shot/Meld/Holy Arrow).
- **Sniper** — Snipe (arrow that starts slow and accelerates, unlimited range), Target (marks a random enemy for bonus damage + reveal), **Falcon** companion — *"summons a Falcon to aid the Sniper... if the falcon dies, the sniper loses 40% of its max hitpoints"* with upgradeable Falcon abilities (Replace / **Homing Beacon** — *"carries a beacon which slightly homes the snipers arrows toward it"* / Follow) — this is the **direct ancestor of the Dota version's Summon Hawk/Ayden ability**, same damage-backlash-on-death and homing-assist design, just renamed.
- **Gravity** — Gravitational Field (AoE 300→600 that curves both allied and enemy arrows, 25s→40s duration), Gravity Enhance (toggle: own arrows gain a pull field but drain 1 mana/arrow and move slower).
- **Illusionist** — Time Distort (slows enemy arrows in an 800-range field), Image (splits each arrow into 3 lower-damage copies), Save Time Plane / Construct Time Plane (a two-part ability pair: bank up to 9–15 arrows invisibly, then release them all at once after a delay).
- **Demolitionist** — Explode/Detonate (AoE 200, 125→200 dmg, detonates charges planted by all previously-fired arrows) — direct ancestor of the Dota Demolitionist's Detonate.
- **Revolver** — Revolve (captures 2–5 nearby arrows — allied or enemy — orbiting them around her at reduced future damage) + Unleash (flings all captured arrows at a point, restoring full damage, 3000 range).

`[wc3 w3a]` `[wc3 w3u]`

Several high-tier abilities are gated behind the **lifetime kill-rank system** (see Economy): *"This hero requires rank Marksman (200)"*, *"...rank Archer (100)"*, *"...rank Ranger (500)"*, *"...rank Hunter (1000)"*, *"...rank Master (2000)"*, *"...rank Assassin (1500)"* `[wc3 w3a]`.

The WC3 predecessor supports **up to 12 player slots** ("Full House") `[wc3 wts]` `[wc3 w3i]`, vs. the Dota remake's fixed 10-player FFA — a structural difference from the plan's assumed roster size (plan assumed 5 archer kits for the Dota-side content plan; ground truth is 4 shipped Dota archers / 6 WC3 archers — see Unknowns).

---

## Items

### Dota 2 "Archer Wars" — confirmed 19-item shop

Cross-referencing the shop category KV against item costs `[github rmwxiong]` accounts for **exactly 19** purchasable items, matching the store description's *"19 unique items"* `[wiki]` `[workshop]`:

| Shop tab | Item (display name) | Cost | Notes |
|---|---|---|---|
| consumables | Ward | 100g | Placeable, gives sight, lasts 5 minutes |
| attributes (gems) | Swap Gem | 300g | Active: swap location with targeted player |
| attributes | Sacrificial Gem | 300g | Active "Blood Shield": sacrifice HP for temporary armor |
| attributes | Burst Gem | 300g | Active "Burst": temporary movement speed |
| attributes | Pull Gem | 300g | Active: pull targeted player toward you |
| attributes | Vision Gem | 300g | Active "Improved Sight": extends day/night vision |
| weapons_armor | Reinforced Bow | 750g | Flat arrow damage bonus (component tier) |
| weapons_armor | Lifesteal Mask | 700g | Passive 10% lifesteal on arrow hits |
| weapons_armor | Marksman's Luck I/II/III | 600/1200/1800g | Stacking crit chance + crit damage (3 upgrade tiers, same display name) |
| weapons_armor | Dual Arrows | 300g | Passive **"Double Shot"** — every 4th arrow fires an extra, reduced-damage arrow |
| weapons_armor | Mana Siphon | 300g | Passive: 35% chance to steal ~50 mana on hit + mana regen |
| weapons_armor | Astral Compass | 300g | Passive **"Starfall"** — every 3rd arrow-hit calls down a star for extra damage + mana regen |
| misc | Elven Boots | 300g | + movement speed (component) |
| misc | Eagle Eye | 150g | Passive true sight vs invisible units/wards; **drops on death** |
| basics (tier-1 recipe) | Welling Boots (`wov`) | recipe 300g → item 600g | + move speed, + health |
| basics (tier-1 recipe) | Enchanted Boots | recipe 500g → item 800g | + move speed (rare tier) |
| artifacts (tier-4) | Phoenix Shortbow (fire arrows) | recipe 250g → 1000g | Passive chance to apply burn DoT |
| artifacts (tier-4) | Jötnar's Warbow (frost arrows) | recipe 250g → 1000g | Passive chance to slow |
| artifacts (tier-4) | Raiju's Longbow (lightning arrows) | recipe 250g → 1000g | Passive chance to speed arrow + reduce enemy armor |

`[github rmwxiong]`

**Cut / unused content:** three items have full localization strings (name + description) but **do not appear** in the shop KV at all — **Golem Belt Buckle** (`health_amulet`, +HP regen/+health), **Nix Tome** (`mana_talisman`, +mana/+mana regen), **Blade of Last Resort** (`suduko_blade`, active "Suicide" — self-damage). These read as designed-then-cut or work-in-progress items from the Jun-2015 snapshot. `[github rmwxiong]` — `DESIGN-FRESH` whether they ever shipped.

Non-localized component/recipe ingredients also exist in the item KV (generic Dota tooltips, no custom name recovered): `item_ring_reg` (150g), `item_health_orb` (250g), `item_health_crystal` (500g), `item_mana_stone` (200g), `item_mana_orb` (200g) — these feed the boots/gem recipe chains above.

The item shop screenshot `[screenshot 536261634151966705]` (low-res, 666×590) shows a two-panel "BASICS / UPGRADES" tabbed layout with colored gem-style icons, a horn/curved icon, a skull-mask icon, boot icons, a purple eye icon, and "FIRE / ICE(?) / LIGHTNING" element tags on the upgrades side — visually consistent with the KV data above (gems, Lifesteal Mask, boots, Eagle Eye, elemental arrows) but the exact icon-to-item mapping is a best-effort visual read, not verified pixel-for-pixel against the KV.

### WC3 "Archer Wars: Legacy" — item economy (predecessor reference)

Recovered via string-extraction of `war3map.w3t` `[wc3 w3t]`:

- **Boots of Speed** (20g, +40 move speed, stackable limit 2) → **Uber Boots** (requires 2 Boots of Speed; +100 move speed **and** a 20s-cooldown teleport to any allied Ancient of War)
- **Ring of Regeneration** (15g) + **Health Stone** (25g, +100 HP) + **Vitality Fairy** (50g, +200 HP) → **Mega Stone** (+300 HP, +4 HP regen)
- **Sobi Mask** (20g, +0.25 mana regen/s) + **Pendant of Mana** (20g, +5 mana) → **Mana Stone** (+15 mana, +0.5 mana regen/s)
- Mega Stone + Mana Stone → **The Great Stone** (+300 HP/+4 regen/+15 mana/+0.5 mana regen — the fully combined tank/caster item)
- **Improved Bow** (100g, +25 damage, stackable to 3) → **Fire Bow** / **Ice Bow** / **Lightning Bow** (50g scrolls; each requires Improved Bow) → **Elemental Bow** (75g, +75 damage, combines all three elemental procs)
  - Fire Bow: 18% chance to burn (10 dmg/s ×10s) + chance for a "ring of fire" AoE (200 dmg, does not trigger in water)
  - Ice Bow: 15% chance for frost nova (75 dmg + 50% slow, 1.5s freeze if target is in water)
  - Lightning Bow: 15% chance to call lightning (100–125 dmg, "water conducts electricity")
- **Critical Strike** (3 upgrade levels, 10/15/20% chance, .25/.33/.5 damage factor) — direct ancestor of Marksman's Luck
- **Double Shot** (30g): "every 10 shots, the archer is able to repeat the attack with a short delay" — ancestor of Dual Arrows
- **Mana Steal** (30g): 25% chance to steal enemy mana on hit — ancestor of Mana Siphon
- **Starfall** (30g): "every 10 successive hits, a starfall will be casted" — ancestor of Astral Compass
- A combined **"Double Shot/Mana Steal/Starfall"** item exists, bundling all three passives
- **Lifesteal** (70g, 20% lifesteal) — ancestor of Lifesteal Mask (which halved the value to 10%)
- **Clear Sight** (15g): reveals invisible units near the hero, **drops on death** — ancestor of Eagle Eye (identical "drops on death" clause survived verbatim into the Dota remake)
- **Sentry Ward** (5g each, 300s duration, 60s cooldown) — near-identical to the Dota Ward item (100g, 5-minute/300s duration)

`[wc3 w3t]`

**Lineage is very direct**: nearly every Dota-side item traces to a named WC3-side predecessor item, generally simplified (fewer tiers, flatter costs, percentages often halved or rounded).

---

## Abilities

See the **Archers** section above for the full per-archer ability breakdown (both games) — abilities are archer-specific in both titles rather than being a separate shared skill tree, so they're documented there to avoid duplication. Key cross-game ability lineages:

| Dota ability | WC3 predecessor ability | Note |
|---|---|---|
| Fade | Meld | Same "dodge arrows, still hittable by wards/gem/reveal" wording, almost verbatim `[github rmwxiong]` vs `[wc3 w3a]` |
| Locate (radar reveal) | *(Ancient of War "Nature's Eyes" channel — costs the Ancient 2 mana, reveals archers on minimap for 3s, 10s CD)* | Conceptually similar reveal-utility, mechanically reattributed from a base-structure ability (WC3) to a per-hero ability (Dota) |
| Holy Arrow / Comet Arrow | Holy Arrow (WC3: 450→750 dmg + shockwave + burn DoT + self-heal) | Dota version dropped the heal-and-shockwave complexity, keeping pure burst damage |
| Detonate (Demolitionist) | Explode (WC3 Demolitionist) | Same "detonate all previously-fired arrows for AoE" concept, nearly unchanged |
| Summon Hawk / Ayden | Falcon (WC3 Sniper) | Same companion-unit-with-backlash-on-death design; Homing Beacon → "hawk always invisible" simplification |
| Hook (Shadow, reuses Pudge's Meat Hook) | *(no direct WC3 equivalent found — Shadow appears to be a Dota-only addition, not present in the 6-class WC3 roster)* | `DESIGN-FRESH` — Shadow's grapple kit has no traceable WC3 ancestor |

---

## Maps

### Dota 2 "Archer Wars"

- Single `.vmap` in the Jun-2015 source tree, internal name **`archer_wars`** `[github rmwxiong]`.
- The team-select lobby screenshot (`[screenshot 525015673145678860]`) shows a HUD label **"MAP: CLASSIC_WOODS"** and a forest/misty environment — this is from the final (2025 Wayback) snapshot, so likely the shipped map's internal display name by release, distinct from the dev-tree's literal filename.
- 10 colored FFA team slots visible in the same screenshot: **Blue, Pink, Teal, Purple, Yellow, Orange, Green, Light Blue, Dark Green, Brown** — confirms the plan's existing 10-FFA-teams design already matches the original.
- A 2020s-era Steam comment references *"the 5 player map"* `[comment]` (a smaller variant, separate from the main 10-player map) and another mentions a bug on *"small forest oasis"* `[comment]` — together these suggest **at least 2 maps existed by the time of removal** (a 10p map + a 5p map, possibly the "small forest oasis" being a location within one of them). This wasn't present in the Jun-2015 dev tree (single-map only) — added later in the mod's life. `DESIGN-FRESH` for exact map count/names.

### WC3 "Archer Wars: Legacy"

- Single terrain, tileset **"A"** (Ashenvale), dimensions **160×192**, playable area **152×184**, "Full House" (12) recommended players `[epicwar]` `[wc3 w3i]`.
- Objective (per in-game description): *"protect their Ancient of War and destroy their enemies"* — i.e., base-destruction structure defense by default, not pure deathmatch. `[wc3 wts]`
- Alternate modes reachable via chat command: `ffa` (Free For All), `2team`–`6team` (team splits), `dm(x)` (Deathmatch to x kills — this is the mode structurally closest to the Dota remake's "first to 20"). `[wc3 wts]`

---

## Economy

### Dota 2 "Archer Wars"

- Per the store description: **no gold lost on death**, and a **passive experience gain for players who are behind** — an explicit catch-up/rubber-banding design to keep comebacks possible. `[wiki]` `[workshop]`
- Shop UI: two side-by-side panels, each with **BASICS / UPGRADES** tabs; "Shift-click shop items to set Quick Buy." `[screenshot 525015673145679471]` `[screenshot 536261634151966705]`
- Component → recipe → tier-4 "artifact" item progression (elemental bows cost 250g recipe + 1000g final item) mirrors the WC3 predecessor's tiered economy almost exactly, just with fewer intermediate tiers.

### WC3 "Archer Wars: Legacy"

- Starting gold configurable via chat command `sg(x)`. `[wc3 wts]`
- A **persistent, presumably cross-match, lifetime-kills rank system** gates access to certain hero ultimate-tier abilities:

  | Rank | Kills needed |
  |---|---|
  | New | 0 |
  | Beginner | 10 |
  | Novice | 30 |
  | Trainer | 60 |
  | Archer | 100 |
  | Marksman | 200 |
  | Ranger | 500 |
  | Hunter | 1000 |
  | Assassin | 1500 |
  | Master | 2000 |
  | Priestess | 5000 |
  | Angel | 10000 |
  | Goddess | 20000 |

  `[wc3 wts]` — confirmed used as an ability-unlock gate in practice (e.g. *"This hero requires rank Marksman (200)"*) `[wc3 w3a]`. This system has **no equivalent in the Dota remake** (which is a fresh-every-match, first-to-20-kills design) — it's WC3-only predecessor DNA that the remake deliberately dropped in favor of a flatter, session-based design.

---

## WC3 Legacy reference

(See Archers/Items/Abilities/Maps/Economy sections above for the detailed WC3-side data — consolidated here per the plan's requested section, with attribution/credits and provenance.)

- **Title/version extracted:** "Archer Wars: Legacy 1.3e", map author **cleeezzz**, terrain by **Devrak and Rei**. `[wc3 wts]`
- **Credited tools/assets** (from the in-game credits string): Vexorian (NewGen, Optimizer — WC3 modding tools), WILLALLMIGHTY (Black Hole Model — used by the Gravity archer's ultimate), Skizzik (Pentagram Aura), JetFangInferno (Spiral Aura, Ignis Aura), General Frank (Modified Aura). Special thanks to U_R_A_NOOBCAKE and Queens_Joker (Renendaru). `[wc3 wts]`
- **Player commands** (chat-typed, from the in-game help text): `-zoom xxxx` / `-zoom overhead`, `-delay`, `-ms` (show archer speed), `-tt xx` (timed text), `-save` (save rank). `[wc3 wts]`
- Multiple historical versions exist on Epic War / WC3Maps / w3reforged.com (1.1, 1.2d, 1.2e, 1.3e, 1.4d) — v1.3e (2MB, downloaded here) was chosen as the latest cleanly-downloadable version at time of research; a note on some hosting mirrors warns some versions "were determined to have cheats embedded in the script" `[web search]` — not relevant to us since no script/JASS was extracted or used.
- **Extraction methodology:** the `.w3x` is a standard MPQ archive with a 512-byte `HM3W` user-data header preceding the `MPQ\x1a` signature. `mpyq` (pip) parses the header/hash/block tables correctly but does not implement MPQ file decryption at all (raises `NotImplementedError` unconditionally) — all of this map's game-data files are encrypted (a completely standard, publicly-documented MPQ feature, not something specific to this mod). A minimal decryptor implementing the public MPQ crypto (classic Blizzard crypt-table + hash-based file keys, with `FIX_KEY` offset adjustment for files that need it) was written to complement `mpyq`'s table parsing. This successfully recovered `war3map.wts` (strings), `war3map.w3i` (map info), `war3map.w3u` (units/heroes), `war3map.w3a` (abilities), `war3map.w3t` (items), `war3map.w3e` (terrain), `war3mapSkin.txt`, and `war3mapMisc.txt`. **`war3map.j`** (compiled JASS logic), **`war3mapUnits.doo`** (placed neutral units), **`war3map.wtg`/`.wct`** (GUI trigger data) were **not present under their standard hash-table names** in this archive at all (not merely encryption failures — the hash lookup itself returned nothing), consistent with map protection that strips those specific entries. This is actually convenient for the clean-room rule: no compiled game logic was extracted or read, only object-data strings (names/tooltips/numbers), matching the "names, rules, numbers, descriptions only" instruction exactly.

---

## Unknowns

Facts that could not be recovered, or were only partially recovered — flagged `DESIGN-FRESH` where Plan 2 should treat the gap as free design space rather than something to match:

1. **Dota changelog page** (`steamcommunity.com/sharedfiles/filedetails/changelog/358561265`) has **zero Wayback snapshots** — confirmed via CDX queries (plain, `matchType=prefix`, 3 retries each). The workshop page itself reports "36 Change Notes" existed, but none of that patch history is archived anywhere found. `DESIGN-FRESH` for all balance-patch history.
2. **Dota discussions page** (`.../discussions/358561265` and `/workshop/discussions/?id=358561265`) also has **zero Wayback snapshots**. Only 1 of the "View All (3)" discussion threads was recoverable, via the "Popular Discussions" widget embedded in the 2025 workshop-page snapshot: a pinned bug-report thread (14 replies, opened 20 Jun 2015 by Viggzta, last reply 17 Aug 2022) listing known bugs — *"Can't buy items half way through a match"*, *"Recipe not combining if moved to inventory while dead"*, *"Boots stacking with self"*. The other 2 threads are `DESIGN-FRESH`.
3. **rmwxiong GitHub mirror is a Jun-2015 dev snapshot**, ~4 months into the mod's ~13-month development (Feb 2015 → Mar 2016, 36 changelog entries). It shows only 4 archers, 1 map, and no "5-player map" — but later Steam comments (2020s-era) reference a 5-player map and a "small forest oasis" location/bug, meaning **content was added after this snapshot that we have no direct source for**. Exact final archer count, final map roster, and any 5th/6th archer are `DESIGN-FRESH`.
4. **Exact shipped-2016 numeric balance** (damage/cooldown/range/costs) is only confirmed for the Jun-2015 snapshot's values — up to 35 further changelog entries could have retuned these numbers before the 1 Mar 2016 "Updated" date. Treat all specific numbers in this dossier as **directional, not final-shipped-value guarantees**.
5. **YouTube gameplay footage**: only one directly relevant video was found via search — "Dota 2 - SingSing: Archer Wars Funny Custom Game" (uploaded 29 Jun 2015) `[video]` — its actual video content, description, and comments could not be fetched (YouTube's page is JS-rendered; WebFetch returned only boilerplate footer). Only the title and upload date are known. No other gameplay videos surfaced in two separate search queries. `DESIGN-FRESH` for any visual/gameplay detail beyond what the 5 recovered Steam screenshots show.
6. **Shop screenshot item-icon mapping** (`[screenshot 536261634151966705]`) is low-resolution (666×590) and was read visually, not decoded byte-for-byte against the KV item list — treat the tab layout (Basics/Upgrades × 2 panels, elemental tags) as confirmed, but exact icon↔item correspondence as approximate.
7. **"CLASSIC_WOODS" map name** appears in exactly one HUD screenshot from a single 2025 Wayback snapshot — no other source corroborates it as the final/only map name, and it doesn't appear anywhere in the Jun-2015 source tree (which just calls the single map `archer_wars`). `DESIGN-FRESH` whether this was always the name or a later rename.
8. **Cut Dota items** (Golem Belt Buckle, Nix Tome, Blade of Last Resort) have full tooltip localization but never appear in the shop KV — unknown whether they shipped in a later patch (post Jun-2015 snapshot) or were abandoned entirely. `DESIGN-FRESH`.
9. **Shadow's Hook ability has no traceable WC3 predecessor** among the 6 WC3 archer kits recovered — it may be a Dota-only addition, or its WC3 ancestor simply wasn't captured (falls outside the 4-archer Jun-2015 snapshot, or WC3 v1.3e specifically vs. a different WC3 version). `DESIGN-FRESH`.
10. **WC3 compiled logic** (`war3map.j`/`.wtg`/`.wct`) was not recoverable from the map archive at all (hash-table lookups came back empty, likely due to map protection stripping those entries) — this is a hard technical dead-end, not merely a time-boxing choice, but it also means no compiled game logic was ever read, which is the clean-room-safe outcome anyway.
11. **Component item costs** in the WC3 items dump (Ring of Regeneration, Health Stone/Orb/Crystal, Mana Stone/Orb, Sobi Mask, Pendant of Mana, Improved Bow) were recovered via best-effort regex string extraction from the binary `war3map.w3t`, not a full structured field parse — a few adjacent name/cost/description strings could plausibly be mis-attributed to the wrong item in edge cases. Treat as directional.
