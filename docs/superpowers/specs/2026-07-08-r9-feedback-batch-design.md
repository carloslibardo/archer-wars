# R9 Playtest Feedback Batch — Design Spec (2026-07-08)

Carlos's R9 Mac playtest (post-`678cd2a`, hotkeys + hover CONFIRMED FIXED) produced 6 new work items. This spec covers all of them. Execution model per Carlos: spec first, then orchestrator dispatches executor agents + a reviewer agent.

## Context / confirmed state

- Native hover tooltips WORK now (EndScreen hover-theft fixed). Screenshots show healthy native ability tooltips (Hook L3, Grapple Volley L1).
- All non-ult abilities castable from spawn (SLOT_BASELINE floor).
- Custom sidebar shop works; native tooltip layer proven healthy.

## Item 1 — W (Hook) and R (Grapple Volley) have no effect (BUG, root cause found)

**Report:** "both W and R looks not working as expect it only animate something in my front without any effect."

**Root cause (code inspection, `src/vscripts/modifiers/modifier_grapple_pull.ts`):** the modifier is linked as `LuaModifierMotionType.HORIZONTAL` but **never calls `ApplyHorizontalMotionController(this)` on its parent**. For Lua motion modifiers the engine only ticks `UpdateHorizontalMotion` after that call. So: projectile flies (visual), on hit the modifier is added (target briefly ROOTED — invisible in play), motion never ticks, zero pull. Affects `archer_hook` (W), `archer_grapple_volley` (R), and `item_pull_gem` (same shared modifier).

**Fix:**
- `OnCreated` (server): `const applied = this.GetParent().ApplyHorizontalMotionController(this); if (!applied) this.Destroy();`
- `OnDestroy` (server): `this.GetParent().RemoveHorizontalMotionController(this);`
- Implement `OnHorizontalMotionInterrupted(): void { this.Destroy(); }` (engine calls it when another motion controller preempts; without it the modifier lingers rooted).

**Acceptance:** casting Hook at an enemy pulls them to within ~40 units of caster (or until `pull_duration` elapses). Grapple Volley pulls every struck enemy. Pull Gem item unchanged behavior-wise but now actually pulls.

## Item 2 — Hawk summoned by Shadow has no visual (BUG + design change)

**Report:** "the hawk summoded by shadow has no visual" — screenshot shows floating healthbar + raw `#NPC_ARCHER_SCOUT_BIRD` portrait name.

**Root cause:** `npc_archer_scout_bird` v1 deliberately uses `models/development/invisiblebox.vmdl` (no mesh) + `modifier_archer_fade` (invisibility). Player sees literally nothing. Also loc token `npc_archer_scout_bird` missing from `addon_*.txt` (raw token in portrait).

**Design change (v1.1):** the OWNER should see their hawk.
- Model: `models/heroes/beastmaster/beastmaster_hawk.vmdl` (stock Dota bird, no custom model work), `ModelScale` ~0.8.
- Keep `modifier_archer_fade` (invisible to enemies = "cloaked scout bird"; owner sees the standard translucent-invis rendering, which is the desired visual).
- Add loc tokens: `"npc_archer_scout_bird" "Scout Hawk"` (en) / `"Falcão Batedor"` (pt-BR).
- Fix Summon Hawk ability description mismatch: current text says "if it dies you lose a portion of your max health" but the v1 bird is untargetable and no backlash exists. Rewrite `DOTA_Tooltip_ability_archer_scout_bird_Description` (en + pt-BR) to describe actual behavior: "Summon a cloaked hawk at the target point, granting vision of the area for a duration. Invisible to enemies."

**Acceptance:** casting F shows a translucent hawk model at target point for the owner; portrait shows "Scout Hawk"; tooltip text matches actual behavior. Localization tests still green (token-mirror test forces pt-BR parity).

## Item 3 — Increase cooldown of arrow skills (BALANCE)

**Report:** "increase coldown of arrow skills."

Current (`game/scripts/npc/npc_abilities_custom.txt`): `archer_arrow` (Q) `1.5 1.4 1.3 1.2`; class W shots: `archer_spread_shot` 8, `archer_sniper_shot` 10, `archer_explosive_arrow` **3** (outlier), `archer_holy_arrow` 60.

**Change:**
- `archer_arrow`: `1.5 1.4 1.3 1.2` → `"3.0 2.8 2.6 2.4"` (halves spam rate; skillshot dodge windows matter again).
- `archer_explosive_arrow`: `3` → `"8"` (parity with the other class W shots).
- Leave spread/sniper/holy/hook/volley untouched.

Values are a tuning first pass — expect iteration after next playtest.

**Acceptance:** KV values updated; no test pins old values (verify by grep); native tooltip shows new cooldowns automatically.

## Item 4 — Clicking shop obelisk opens a BIG visual shop window (FEATURE)

**Report:** "I would like to clicking on him open the bigger and visual window to see the itens list" + earlier: "big squares and hover it to see the effect before buy."

**Design:** new centered modal `#ShopWindow` in hud.xml, built by `shopPanel.ts` from the same `archer_wars_shop_catalog` net table:
- Grid of large square tiles (~96px `DOTAItemImage`), item name + cost under each tile, wrapping flow layout.
- Hover tile → existing self-owned `#ShopTooltip` card (name/cost/description + zone hint). Native tooltip layer stays out of this path for now (proven-safe path).
- Click tile → buy via existing `archer_wars_shop_buy_request` (zone-gated server-side; out-of-zone the tiles render dimmed and the tooltip explains the unlock, same copy as today).
- OPEN triggers: clicking/query-selecting the `npc_archer_shop` obelisk (existing `refreshShopClicked` query-unit logic — reuse, but route to the window instead of expanding the sidebar).
- CLOSE: visible ✕ button; deselecting the obelisk; and a close on the window's own backdrop area. NOT fullscreen-hittest: the window panel itself is hittest, everything outside must stay hittest-false (hard lesson from EndScreen hover theft — no fullscreen hittest overlays, ever).
- The window must hide on `dota_game_state_change` away from IN_PROGRESS states (same persisted-HUD lesson).

**Acceptance:** click obelisk → big grid window; hover tile → description card; click tile in zone → item bought; ✕ or deselect → closed; no hover degradation anywhere else while window closed.

## Item 5 — Sidebar shop needs open/close toggle (FEATURE)

**Report:** "should have a toggle to allow me open/close this."

**Design:** collapse control on the existing left sidebar `#ShopPanel`:
- Header button (`▼ SHOP` / `▲ SHOP` or similar) toggling a `ShopPanel_Collapsed` class; collapsed state shows ONLY the slim header strip (zone status stays visible — it is safety-relevant info).
- State is session-local (JS var); default EXPANDED (current behavior preserved).

**Acceptance:** clicking toggle collapses list to header; clicking again restores; buy flow unaffected.

## Item 6 — Remove the "SKILLS — hover to read" pill (CLEANUP)

**Report:** "remove this hover button - now that we solved native issues with itens."

**Design:** delete the KitCard mitigation UI entirely — it existed only because native tooltips were dead (now fixed):
- Remove `#KitCardButton` + `#KitCard` from `content/panorama/layout/custom_game/hud.xml` (lines ~63–71) and the `kitCard.js` script include (line 14).
- Delete `src/panorama/kitCard.ts` and its CSS block (in `hud.css` or wherever `KitCard__*` classes live).
- Remove `KitCardButton`/`KitCard` from the AW-HOVER WATCH_IDS + `kitHover` probe in `src/panorama/hud.ts`.

**Acceptance:** pill gone from HUD; `bun run build` clean (no dangling references); ability info available via native hover.

## Cross-cutting

- **Toolchain:** local allowed: `bunx vitest run`, `bun run build`, `tsc --noEmit`. NO dev servers/Dota launches locally.
- **Deploy pipeline (orchestrator-only):** panorama changes require VM resourcecompiler round-trip + rsync into Mac addon + `scripts/sync-mac.sh` for lua/loc. Executors do NOT deploy.
- **Loc files:** `game/resource/addon_*.txt` are UTF-8 **with BOM** — never re-encode; localization.test.ts pins this and token parity en↔pt-BR.
- **No fullscreen hittest panels** (EndScreen lesson).
- Executors must not commit; orchestrator commits after review.
