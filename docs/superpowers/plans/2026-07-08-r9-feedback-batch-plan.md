# R9 Feedback Batch Implementation Plan

> **For agentic workers:** each task below is dispatched to a fresh executor agent; a reviewer agent gates the combined diff. Executors: implement + run local checks only (`bunx vitest run`, `bun run build`, `bunx tsc --noEmit -p src/vscripts` / `-p src/panorama`). Do NOT commit, do NOT deploy, do NOT touch git state.

**Goal:** Fix grapple pull (W/R), give the scout hawk a visual + name, raise arrow cooldowns, add a big obelisk-opened shop window, make the sidebar shop collapsible, remove the SKILLS pill.

**Spec:** `docs/superpowers/specs/2026-07-08-r9-feedback-batch-design.md` (read it first — acceptance criteria live there).

**Architecture:** four independent tasks with disjoint file sets, executable in parallel. Orchestrator handles build → VM compile → Mac rsync → commit.

## Global constraints

- Loc files `game/resource/addon_*.txt`: UTF-8 with BOM, en/pt-BR token sets must mirror exactly (`tests/localization.test.ts` enforces).
- No fullscreen `hittest="true"` panels — ever (EndScreen hover-theft lesson).
- Panorama panels: XML `visible="false"` is unreliable at runtime — JS must own boot visibility.
- Match existing code style/comment density.

---

### Task A: Grapple pull motion controller (fixes W + R + Pull Gem)

**Files:**
- Modify: `src/vscripts/modifiers/modifier_grapple_pull.ts`

**Steps:**
1. In `OnCreated`, after storing params, add (server-only):
```ts
if (!IsServer()) return;
if (!this.GetParent().ApplyHorizontalMotionController(this)) {
    this.Destroy();
}
```
2. Add:
```ts
OnDestroy(): void {
    if (!IsServer()) return;
    this.GetParent().RemoveHorizontalMotionController(this);
}

OnHorizontalMotionInterrupted(): void {
    this.Destroy();
}
```
3. Add a comment on `OnCreated` recording the 2026-07-08 root cause (linked HORIZONTAL motion modifier never ticked `UpdateHorizontalMotion` without `ApplyHorizontalMotionController` — W/R "animates but no effect").
4. Verify: `bunx tsc --noEmit -p src/vscripts` clean; `bunx vitest run` green; `bun run build` clean.

### Task B: Scout hawk visual + loc + description truth

**Files:**
- Modify: `game/scripts/npc/npc_units_custom.txt` (npc_archer_scout_bird block, ~lines 9–25)
- Modify: `game/resource/addon_english.txt`, `game/resource/addon_brazilian.txt`

**Steps:**
1. Unit KV: `"Model" "models/heroes/beastmaster/beastmaster_hawk.vmdl"`, add `"ModelScale" "0.8"`. Keep BaseClass/health/movement as-is. Update the block comment (visible-to-owner hawk, cloak via modifier_archer_fade).
2. Loc (BOTH files, keep UTF-8 BOM, edit with the same formatting as neighboring tokens):
   - `"npc_archer_scout_bird"` → en `"Scout Hawk"`, pt-BR `"Falcão Batedor"`.
   - Rewrite `"DOTA_Tooltip_ability_archer_scout_bird_Description"` → en `"Summon a cloaked hawk at the target point, granting vision of the area for a duration. Invisible to enemies."`; pt-BR equivalent (`"Invoca um falcão camuflado no ponto alvo, concedendo visão da área por um tempo. Invisível para os inimigos."`). Remove the stale "lose max health if it dies" claim.
3. Verify: `bunx vitest run tests/localization.test.ts` green (BOM + mirror tests), full `bunx vitest run` green.

### Task C: Arrow cooldown tuning

**Files:**
- Modify: `game/scripts/npc/npc_abilities_custom.txt`

**Steps:**
1. `archer_arrow` `AbilityCooldown` → `"3.0 2.8 2.6 2.4"`.
2. `archer_explosive_arrow` `AbilityCooldown` → `"8"`.
3. `grep -rn '1\.5 1\.4' tests/ src/` — confirm nothing pins old values; fix any test that does.
4. Verify: `bunx vitest run` green.

### Task D: Shop window + sidebar toggle + remove SKILLS pill

**Files:**
- Modify: `content/panorama/layout/custom_game/hud.xml`
- Modify: `src/panorama/shopPanel.ts`
- Modify: `content/panorama/styles/custom_game/shopPanel.css`, `hud.css` (KitCard styles removal)
- Modify: `src/panorama/hud.ts` (remove KitCard from WATCH_IDS + kitHover probe)
- Delete: `src/panorama/kitCard.ts`

**Steps:**
1. **Remove SKILLS pill:** delete `#KitCardButton` + `#KitCard` panels and the `kitCard.js` include from hud.xml; delete `src/panorama/kitCard.ts`; delete `KitCard__*` CSS; in `hud.ts` drop `KitCardButton`/`KitCard` from WATCH_IDS and the `kitHover` lines in the AW-HOVER poll.
2. **Sidebar toggle:** add a header row to `#ShopPanel` with a `#ShopPanelToggle` button (label `SHOP ▾` / `SHOP ▸`); onactivate toggles `ShopPanel_Collapsed` class on `#ShopPanel`; CSS hides `#ShopPanelItems` + zone hint when collapsed (zone STATUS label stays visible). Default expanded.
3. **Shop window:** add to hud.xml (sibling of ShopPanel, NOT fullscreen):
```xml
<Panel id="ShopWindow" class="ShopWindow" hittest="true" visible="false">
    <Panel class="ShopWindow__Header">
        <Label id="ShopWindowTitle" class="ShopWindow__Title" text="#npc_archer_shop" localize="true" />
        <Button id="ShopWindowClose" class="ShopWindow__Close"><Label text="✕" /></Button>
    </Panel>
    <Label id="ShopWindowZone" class="ShopWindow__Zone" text="" />
    <Panel id="ShopWindowGrid" class="ShopWindow__Grid" />
</Panel>
```
   CSS: centered (~70% width, max ~900px), wrapping flow grid, ~96px square `DOTAItemImage` tiles with name+cost labels beneath, dimmed tile style when out of zone.
4. In `shopPanel.ts`:
   - Extract catalog iteration so sidebar rows AND window tiles build from the same sorted catalog data.
   - Tile hover → existing `showTooltip(...)` / `hideTooltip()`; tile click → same `archer_wars_shop_buy_request` send (server stays the gate); reflect `insideZone` on tiles (enable/dim) inside `setZoneStatus`.
   - `refreshShopClicked()` → when query/selection IS the obelisk, `openShopWindow()`; when it stops being the obelisk, close it. `#ShopWindowClose` also closes.
   - JS boot-hide the window; hide on `dota_game_state_change` when `event.new_state` is POST_GAME or below IN_PROGRESS (persisted-HUD lesson).
   - Keep AW-SHOP diagnostics style (`$.Msg` prefixed lines) for open/close/buy.
5. Verify: `bun run build` clean (catches dangling kitCard refs); `bunx tsc --noEmit -p src/panorama` clean; `bunx vitest run` green.

---

### Review gate (reviewer agent, after A–D land)

Full-diff review against the spec: correctness of motion-controller lifecycle (double-Destroy safety: `OnDestroy` fires after `Destroy()` inside `UpdateHorizontalMotion` — ensure no infinite recursion / null parent), loc BOM integrity (`git diff --stat` should show text-only changes; run `bunx vitest run tests/localization.test.ts`), no fullscreen hittest introduced, no leftover KitCard references (`grep -rn -i kitcard src/ content/`), style consistency.

### Orchestrator wrap-up (NOT executors)

`bun run build` → push panorama sources to VM checkout → `vm-buildpanorama.ps1` → pull compiled tree → rsync Mac addon → `scripts/sync-mac.sh` (lua/loc/KV) → commit + push → tell Carlos retest steps.
