# Playtest R3 Fixes Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Fix the 2026-07-07 evening playtest report — ward look/lifetime/consumability/counterplay, shop minimap icon + click-to-open + hover descriptions, camera/minimap bounds, and the addon-wide missing tooltips.

**Architecture:** All gameplay fixes are Mac-side (KV + TSTL lua + Panorama TS — read live by Dota after `scripts/sync-mac.sh`). Only the minimap-boundary bake needs the Windows VM (Source2 map compile). Tooltips get a two-pronged fix: a self-owned Panorama tooltip for the shop (independent of the broken native layer) plus a live binary-search diagnostic for the native ability tooltips.

**Tech Stack:** Dota 2 Source 2 custom game; TypeScript→Lua via TSTL (`src/vscripts`), plain TS Panorama (`src/panorama`), KV (`game/scripts/npc`), UTF-16LE+BOM loc (`game/resource/addon_*.txt`).

## Global Constraints

- Loc files are UTF-16LE + BOM — never write them with plain-UTF-8 tools; edit via iconv round-trip or a UTF-16-aware editor. EN and pt-BR must mirror key-for-key.
- Compiled lua / panorama JS / map vpk are gitignored — commit TS + KV + loc only; delivery to Dota is `bun run build && bash scripts/sync-mac.sh` + FULL Dota restart.
- Never run dev servers/builds beyond the allowed set on the Mac (`bun run build`, `bun run export:arena`, `bunx vitest`, `python3 -m pytest` are allowed).
- VM (`archer-wars-dev`, project `<gcp-project-id>`, zone `us-central1-a`) must be stopped when idle.
- Playtest evidence rule: every fix here was reported by a human; final verification is Carlos's hover/click — smoke covers cast/functional layers only.

## Diagnosis summary (evidence collected 2026-07-07)

| Report | Root cause | Fix surface |
|---|---|---|
| Ward doesn't look like a ward | `item_archer_ward` spawns `npc_archer_scout_bird` = `invisiblebox.vmdl` | Task 1 |
| Ward infinite, should be consumable | `SetCurrentCharges(0)` with no charge KV — item never destroyed | Task 2 |
| Ward should live 2 min | KV `duration` is 300 | Task 2 |
| No counterplay vs wards | No reveal mechanic exists | Task 3 |
| Shop not on minimap | `npc_archer_shop` has no `MinimapIcon` KV | Task 4 |
| Map looks infinite | No `SetCameraBoundsForPlayers` call anywhere; stale jul6 map vpk has no minimap boundary | Tasks 5 + 9 |
| Clicking shop doesn't open store | No selection listener; panel only reacts to zone entry | Task 6 |
| No item descriptions on hover | Native tooltip layer dead addon-wide (see below); shop rows relied on it | Task 7 |
| No skill descriptions on hover | Native ability tooltips dead on BOTH the VM (real SendInput) and Carlos's Mac (real mouse) → addon-level cause, NOT harness. Excluded so far: loc keys (60 + descriptions present), shop dispatch wiring, global mouse hook (removed), full-screen hittest panels (all bounded/hittest=false), `SetDefaultUIEnabled`/`SetHUDVisible` (never called), repeated `DOTAHideAbilityTooltip` (only in mouseout) | Task 8 |

---

### Task 1: Ward unit — real ward model, attackable, enemy-invisible

**Files:**
- Modify: `game/scripts/npc/npc_units_custom.txt`
- Modify: `src/vscripts/items/item_archer_ward.ts`

**Interfaces:**
- Produces: unit `npc_archer_ward` (1 HP, ward model, permanently invisible via `modifier_invisible`) — Task 3 finds it by unit name.

- [ ] **Step 1: Add the ward unit KV** (after `npc_archer_shop` block):

```text
	// Placed ward — spawned by item_archer_ward (items/item_archer_ward.ts).
	// Real observer-ward model so it READS as a ward (2026-07-07 playtest:
	// invisiblebox looked like nothing). 1 HP + attackable: once revealed by
	// Locate (Task 3) any archer destroys it in one hit. Spawned invisible
	// (modifier_invisible added at spawn) — counterplay is Locate, not eyes.
	"npc_archer_ward"
	{
		"BaseClass"						"npc_dota_creature"
		"Model"							"models/props_gameplay/default_ward.vmdl"
		"ModelScale"					"1.2"
		"Level"							"1"
		"StatusHealth"					"1"
		"StatusMana"					"0"
		"MovementCapabilities"			"DOTA_UNIT_CAP_MOVE_NONE"
		"MovementSpeed"					"0"
		"AttackCapabilities"			"DOTA_UNIT_CAP_NO_ATTACK"
		"CombatClassAttack"				"DOTA_COMBAT_CLASSATTACK_NONE"
		"CombatClassDefend"				"DOTA_COMBAT_CLASSDEFEND_NONE"
		"HealthBarOffset"				"140"
	}
```

- [ ] **Step 2: Spawn it (and invisibility) in `item_archer_ward.ts`** — replace the `CreateUnitByName` line and add the modifier:

```ts
const ward = CreateUnitByName("npc_archer_ward", point, false, caster, caster, caster.GetTeam());
if (ward) {
    ward.AddNewModifier(caster, undefined, "modifier_invisible", {});
    ward.SetDayTimeVisionRange(visionRadius);
    ward.SetNightTimeVisionRange(visionRadius);
    Timers.CreateTimer(duration, () => {
        if (!ward.IsNull()) ward.ForceKill(false);
    });
}
```

- [ ] **Step 3: Build**: `bun run build` — expect RC=0 (TSTL warnings OK).
- [ ] **Step 4: Commit**: `git add game/scripts/npc/npc_units_custom.txt src/vscripts/items/item_archer_ward.ts && git commit -m "fix(ward): real ward model unit, spawned invisible, 1-HP killable"`

### Task 2: Ward 2-minute lifetime + true consumable

**Files:**
- Modify: `game/scripts/npc/npc_items_custom.txt` (item_archer_ward block)
- Modify: `src/vscripts/items/item_archer_ward.ts`
- Modify: `game/resource/addon_english.txt` + `game/resource/addon_brazilian.txt` (UTF-16LE+BOM!)

- [ ] **Step 1: KV** — in `item_archer_ward`: change `"duration" "300"` → `"duration" "120"`; add charge keys right under `"ItemCost"`:

```text
		"ItemInitialCharges"			"1"
		"ItemRequiresCharges"			"1"
		"ItemDisplayCharges"			"1"
		"ItemPermanent"					"0"
```

- [ ] **Step 2: TS** — replace `this.SetCurrentCharges(0);` with `this.SpendCharge();` (with `ItemPermanent 0`, spending the last charge destroys the item — vanilla consumable pattern).
- [ ] **Step 3: Loc** — update both loc files via UTF-16 round-trip (`iconv -f UTF-16LE -t UTF-8 … | sed … | iconv -f UTF-8 -t UTF-16LE` preserving BOM): EN description → `"Plant a watchful ward granting 800 vision in the area for 2 minutes. Single use. Revealed and destroyed by enemy Locate."`; pt-BR mirrors in Portuguese.
- [ ] **Step 4: Build + verify**: `bun run build`; `iconv -f UTF-16LE -t UTF-8 game/resource/addon_english.txt | grep "2 minutes"` → 1 hit.
- [ ] **Step 5: Commit**: `git commit -m "fix(ward): 2-min lifetime, single-use consumable, tooltip copy"`

### Task 3: Locate reveals enemy wards (counterplay on every class)

Every class carries Locate (E) — folding ward-reveal into it satisfies "every class should have a skill that sees these wards" with no new slot.

**Files:**
- Modify: `src/vscripts/abilities/archer_locate.ts`
- Modify: `game/resource/addon_*.txt` (Locate description += ward-reveal line)
- Test: `src/vscripts/abilities/__tests__/` (follow existing ability test pattern if one exists for locate; otherwise smoke-covered)

**Interfaces:**
- Consumes: unit name `npc_archer_ward` (Task 1).

- [ ] **Step 1: In Locate's cast handler**, after its existing effect, strip invisibility from enemy wards in the Locate radius (permanent reveal — once spotted, killable):

```ts
const wards = FindUnitsInRadius(
    caster.GetTeam(), caster.GetAbsOrigin(), undefined, radius,
    UnitTargetTeam.ENEMY, UnitTargetType.BASIC, UnitTargetFlags.NONE,
    FindOrder.ANY, false,
);
for (const u of wards) {
    if (u.GetUnitName() === "npc_archer_ward") {
        u.RemoveModifierByName("modifier_invisible");
        MinimapEvent(caster.GetTeam(), u, u.GetAbsOrigin().x, u.GetAbsOrigin().y,
            MinimapEventType.ENEMY_TELEPORTING, 3);
    }
}
```
(`radius` = Locate's existing radius special value; reuse the local it already has.)

- [ ] **Step 2: Loc** — EN Locate description += `" Reveals enemy wards in the area — revealed wards can be attacked and destroyed."`; pt-BR mirror.
- [ ] **Step 3: Build + commit**: `git commit -m "feat(locate): reveal enemy wards in radius — universal ward counterplay"`

### Task 4: Shop minimap icon

**Files:**
- Modify: `game/scripts/npc/npc_units_custom.txt` (`npc_archer_shop`)

- [ ] **Step 1:** Add to the shop unit KV:

```text
		"MinimapIcon"					"minimap_shop"
		"MinimapIconSize"				"512"
```

- [ ] **Step 2:** Commit: `git commit -m "fix(shop): minimap shop icon on both shop structures"`. Human-verify both icons (center + west mount) on minimap.

### Task 5: Camera bounds (kill the infinite-map feel — runtime, no map recompile)

**Files:**
- Modify: `src/vscripts/GameMode.ts` (post-horn hook)
- Modify: `src/vscripts/lib/arenaManifest.ts` (add `cameraBound` const)
- Test: `src/vscripts/lib/__tests__/arenaManifest.test.ts`

- [ ] **Step 1: Failing test** — `expect(ARENA.cameraBound).toBe(4800)` (rim.outer 4500 + 300 margin).
- [ ] **Step 2:** Add `cameraBound: 4800` to the `ARENA` const; run `bunx vitest run src/vscripts/lib/__tests__/arenaManifest.test.ts` → PASS.
- [ ] **Step 3:** In GameMode where the horn/state-change handler runs, apply bounds to every valid player:

```ts
const ids: PlayerID[] = [];
for (let i = 0; i < 24; i++) {
    if (PlayerResource.IsValidPlayerID(i as PlayerID)) ids.push(i as PlayerID);
}
const b = ARENA.cameraBound;
SetCameraBoundsForPlayers(ids, Vector(-b, -b, 0), Vector(b, b, 0));
```

- [ ] **Step 4:** Build + commit: `git commit -m "fix(camera): clamp camera to arena bounds — map no longer feels infinite"`

### Task 6: Click shop unit → open the store panel

**Files:**
- Modify: `src/panorama/shopPanel.ts`
- Modify: `content/panorama/styles/custom_game/shopPanel.css`

- [ ] **Step 1:** Subscribe to selection changes; when the selected unit is a shop, force the panel into `Expanded` mode (wider, shows the Task-7 description column even out of zone; buying stays server-gated by zone):

```ts
GameEvents.Subscribe("dota_player_update_selected_unit", () => {
    const sel = Players.GetSelectedEntities(Players.GetLocalPlayer());
    const isShop = sel.length > 0 && Entities.GetUnitName(sel[0]) === "npc_archer_shop";
    panel.SetHasClass("ShopPanel_Expanded", isShop);
});
```

- [ ] **Step 2:** CSS: `.ShopPanel_Expanded { width: 420px; }` (+ description column visible).
- [ ] **Step 3:** Build + commit: `git commit -m "feat(shop): clicking a shop structure expands the store panel"`

### Task 7: Self-owned hover tooltip for shop rows (full description, native-layer-proof)

**Files:**
- Modify: `src/panorama/shopPanel.ts`
- Modify: `content/panorama/styles/custom_game/shopPanel.css`
- Modify: `content/panorama/layout/custom_game/hud.xml` (tooltip host panel)

- [ ] **Step 1:** Add `<Panel id="ShopTooltip" class="ShopTooltip" hittest="false" visible="false"> <Label id="ShopTooltipName"/> <Label id="ShopTooltipCost"/> <Label id="ShopTooltipDesc"/> </Panel>` inside MainHud (hittest=false all the way down).
- [ ] **Step 2:** In `shopPanel.ts` row wiring, KEEP the native dispatch and ALSO drive the custom panel (localized from the same keys the native layer ignores):

```ts
row.SetPanelEvent("onmouseover", () => {
    $.DispatchEvent("DOTAShowAbilityTooltip", row, internalName);
    const tip = $("#ShopTooltip");
    ($("#ShopTooltipName") as LabelPanel).text = $.Localize(`DOTA_Tooltip_ability_${internalName}`);
    ($("#ShopTooltipCost") as LabelPanel).text = `${cost} gold`;
    ($("#ShopTooltipDesc") as LabelPanel).text = $.Localize(`DOTA_Tooltip_ability_${internalName}_Description`);
    tip.visible = true;
});
row.SetPanelEvent("onmouseout", () => {
    $.DispatchEvent("DOTAHideAbilityTooltip", row);
    $("#ShopTooltip").visible = false;
});
```

- [ ] **Step 3:** CSS: fixed position right of the shop panel (`x: 310px; vertical-align: center;` width 300px, dark bg, gold border — match ShopPanel palette). Word-wrap on desc.
- [ ] **Step 4:** Build + commit: `git commit -m "feat(shop): self-rendered hover tooltip with full item description"`

### Task 8: Native ability tooltip — live binary-search diagnostic (with Carlos, ~5 min)

All static causes are excluded (see diagnosis table). The remaining move is empirical, needs a human + running client:

- [ ] **Step 1 (control):** Launch any OTHER custom game (or normal lobby) — hover an ability. Tooltip shows? (If NO → client-level issue, e.g. HUD scale/driver; stop here and fix client.)
- [ ] **Step 2 (isolate):** In Archer Wars, open console (`-console` launch option), run `cl_panorama_script_help 0; dota_reload_ui` after each edit. Binary-search the live addon copy: `~/Library/Application Support/Steam/…/content/dota_addons/archer_wars/panorama/layout/custom_game/hud.xml` — remove HALF the `<include>` scripts + matching panels, reload HUD, hover test; recurse into the failing half.
- [ ] **Step 3:** When the offending include/panel is found, fix it in `src/panorama`/`content/panorama` in the repo (root-cause it — hittest, event, or style), rebuild, sync, commit with the cause in the message.
- [ ] **Fallback:** if nothing in our HUD is the cause (native tooltips dead even with ALL custom includes removed), extend Task 7's ShopTooltip into a kit tooltip: hover Q/W/E/D/F/R rendered in a thin custom ability strip. Only build this if Step 2 exonerates our HUD.

### Task 9: Minimap boundary baked into the map (VM required)

**Files:**
- Modify: `mapgen/genmap.py` (emit minimap boundary ents)
- Test: `mapgen/test_terrain.py` (or sibling) — boundary coords in generated map JSON/dmx
- VM: `scripts/vm-buildmap.ps1` recompile, pull vpk to Mac addon

- [ ] **Step 1: Failing pytest** — generated map contains two `dota_minimap_boundary` point entities at `(-4600,-4600)` / `(4600,4600)` (rim.outer 4500 + margin, must match ARENA).
- [ ] **Step 2:** Emit the two entities in `genmap.py` alongside existing entity emission; `python3 -m pytest mapgen/ -q` → PASS.
- [ ] **Step 3:** Start VM (`bash scripts/vm.sh start` + tunnel), ship (`tar → scp → aw-extract.ps1 -File`), run `vm-buildmap.ps1`, verify compile log clean.
- [ ] **Step 4:** `scp` the fresh `archer_wars.vpk` from the VM into BOTH the Mac repo `game/maps/` (if tracked… it is gitignored — addon only) and the live addon `…/game/dota_addons/archer_wars/maps/`. Stop the VM.
- [ ] **Step 5:** Commit genmap + test: `git commit -m "feat(map): bake minimap boundary at arena rim"`

### Task 10: Deliver + verify

- [ ] **Step 1:** `bun run build && bash scripts/sync-mac.sh` — confirm output lists all four sync lines.
- [ ] **Step 2:** VM skills smoke (`aw_smoke_skills`) once, expect `pass=60 fail=0` — the exerciser already covers the ward item; `SpendCharge` consumption must grade as PASS "consumed". Stop VM after.
- [ ] **Step 3:** Human checklist for Carlos (FULL Dota restart first):
  1. Hover a skill → tooltip? (Task 8 outcome)
  2. Hover a shop row → custom description card shows? (Task 7)
  3. Click shop tower → panel expands? (Task 6)
  4. Both shops visible on minimap? (Task 4)
  5. Camera stops at arena edge? (Task 5) Minimap matches world? (Task 9)
  6. Buy ward → place → looks like a ward? disappears from inventory after use? dies after 2 min? (Tasks 1-2)
  7. Enemy Locate reveals your ward; one attack destroys it (test with a bot's ward or second account). (Task 3)
