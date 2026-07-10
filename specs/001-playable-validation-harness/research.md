# Research & Root-Cause Evidence — Playable-Validation Harness

**Date**: 2026-07-10 · **Feature**: specs/001-playable-validation-harness

This is the Phase-0 evidence gathering the plan builds on. Per systematic-debugging: root cause before fix. The "bots buy zero items" symptom has **two** independent causes, plus a separate coverage gap.

## Inventory (validated against source)

- **7 classes** (`heroPick.ts` `ALLOWED_ARCHER_HEROES` = 4 base + `TIER_LOCKED_HERO_LIST` = 3 tier-locked): Assault(windrunner), Sniper(mirana), Shadow(drow_ranger), Demolitionist(clinkz) | Ranger(hoodwink, Bronze), Trapper(medusa, Gold), Deadeye(sniper, Diamond).
- **13 abilities** (`npc_abilities_custom.txt` + `abilities/*.ts` + `variants.ts`): archer_arrow, archer_spread_shot, archer_sniper_shot, archer_hook, archer_explosive_arrow, archer_spread_shot_volley, archer_sniper_shot_deadeye, archer_locate, archer_fade, archer_scout_bird, archer_detonate, archer_holy_arrow, archer_grapple_volley.
- **19 catalog items** + 1 fused `item_elemental_bow` (`itemCatalog.ts` `SHOP_ITEMS`).
- **Existing automated backstop**: `qualityGate/effectChecks.ts` (12 ability effect checks) + `itemChecks.ts` (19 item checks, `missingCoverage()` fails the gate on any uncovered catalog item). Staged (teleport-to-pedestal), tools-only via `archer_wars_e2e_quality 1`.

## Cause A (dominant): the bot economy never funds the first item

- Kill bounty = **150 gold** (`GameMode.ts:82 KILL_BOUNTY_GOLD`). Passive gold OFF (`GameMode.ts:200 SetGoldTickTime(999)`).
- Bot build order first item = **`item_welling_boots`, cost 600** (`shopBrain.ts:13 BASIC_BUILD_ORDER`). Full/fullActives tiers start with the same 600 boots.
- `shouldShop(gold, next)` requires `gold >= next.cost` (`shopBrain.ts:44`) → a bot must **bank 600 gold (≈4 kills, unspent)** before it ever *wants* to shop, in either the live path (`nextState:197`) or the respawn-beeline (`nextState:191`).
- In a 9-bot FFA to 20 total kills, kills average ~2/bot → **most bots never reach 600 gold**, so `shouldShop` is false all match and the shop state is never entered. This matches the observed `shop_buy_request` = 0.

**Conclusion**: Even with a perfect shop-commitment fix, bots would still not buy, because they never cross the gold threshold within the recording window. The economy must be addressed for a recording that proves items.

## Cause B (secondary): shop-commitment thrash + non-sticky respawn beeline

- `botAgent.ts:197` — live shop entry requires `snap.enemies.length === 0 || snap.insideShopZone`. In a hot center FFA an enemy is almost always visible, so a bot that *has* the gold still won't commit to walk to the shop; it flip-flops shop↔engage every tick.
- The respawn beeline (`botAgent.ts:191-195`, `shopOnRespawn`) bypasses the enemy check, but: it is re-evaluated every tick and **cleared** the moment `shouldShop` goes false (`:195`), and the retreat branch (`:188`) preempts it when low-HP + enemy — so a bot taking fire en route abandons the shop trip. Net: ≤1 completed buy per life at best, 0 in practice once Cause A is in play.

**Conclusion**: A robust fix makes shop commitment survive visible enemies when the bot is *safe enough*, and keeps the respawn beeline sticky until a purchase actually completes. This is a genuine bot-AI improvement and applies to real matches too (bots should buy items in real games) — it is NOT recording-only.

## Cause C (coverage): the recording path can only ever show 4 of 7 classes

- The engine-drive recording path (`e2eBots.start()` → `assignClasses()` → `classSelect.autoPickRandom`) picks **only from `ALLOWED_ARCHER_HEROES` (base 4)** (`classSelect.ts:87`). The 3 tier-locked classes never appear.
- Even among the base 4, assignment is random → a given recording may miss some.
- `assignAllClassesForSkills()` (`e2eBots.ts:356`) already assigns **all 7** deterministically via `forcePickForTest` (tools-gated, tier gates bypassed) — but only on the staged skills/quality path, with combat OFF.

**Conclusion**: For all-7 classes in *real combat* on video, the engine-drive path needs a deterministic all-7 assignment, gated behind a validation convar so real matches keep random human-like picks.

## Decisions

1. **New tools-only convar `archer_wars_validation`** (default 0). When set on the engine-drive recording path, it turns on: deterministic all-7 class assignment, a bot gold stipend, and the coverage ledger. Real matches (`startFill`) are untouched.
2. **Shop-commitment fix is NOT convar-gated** — it ships as a real bot-AI improvement (Cause B). Only the *economy stipend* and *deterministic classes* and *ledger* are recording-only.
3. **Gold stipend, not item seeding.** Bots receive periodic gold in validation mode so they cross every build-order tier within ~15 min. They still walk to a shop zone, satisfy the real in-zone + gold predicate (`shopEligibility.canPurchase`), spend gold, and receive the item through the real purchase path — then use it in real combat. This is the authenticity line: the *pipeline* (travel → in-zone → purchase → own → use) is genuinely exercised; only the farming time is compressed. Items are NEVER written directly into inventory. The review states this concession plainly (FR-012 / SC-004).
4. **Coverage ledger = console event stream + Mac-side parse.** A lightweight observer prints `[COVERAGE]` lines (class assigned per bot; each ability's first real-combat cast; each item purchased; each item first use). The VM already captures `console.log`; a Mac-side script parses it into the ledger + gaps report. Avoids engine file-IO; matches the existing "grep the log" result pattern (`vm-match.ps1`).
5. **Two-layer proof, tied together.** On-video authenticity (majority of classes/skills/items) + exhaustive automated backstop (`qualityGate` all 13 + 19). SC-005 requires every entry be observed-on-video OR passed-by-backstop OR a named follow-up.
6. **Build order for validation** may be extended/reordered so the stipend surfaces a broad item set (actives + procs + an elemental bow + the fused artifact) rather than only the 6-item full build — to maximize on-video item coverage. Real-match build orders stay as-is.

## Open items to confirm during implementation (cheap, local)

- Exact behavior of `shopOnRespawn` stickiness is unit-testable with a mocked `BotSnapshot` (botAgent deps are injectable) — no VM needed to validate Cause B fix.
- `shopEligibility.canPurchase` predicate + `ShopZone` radius (300) are already unit-tested; the in-zone arrival is geometry-sound (shopPos = nearest manifest point; radius 300).
- Whether the fused `item_elemental_bow` auto-merge triggers for a bot that buys all 3 elemental bows (via `shopPurchase.ts` merge) — validate in the ledger; if bots buy via `AddItemByName` directly (botAgent.shop:279) the merge in `shopPurchase` may not fire. Flag: bot purchases bypass `shopPurchase` handler. **This means item procs/actives work but the fused-bow merge and any purchase-handler side effects may not** — the plan routes bot buys through the same purchase path or replicates the merge.
