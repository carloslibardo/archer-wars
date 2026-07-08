// Always-visible shop reference + buy panel: the 19 custom items (mirrored
// from `lib/itemCatalog.ts` via the `archer_wars_shop_catalog` net table)
// plus whether the local player is currently standing in the center shop
// zone. Buying is only enabled while in-zone (design spec §1: "physical zone
// at map center... deliberate ambush bait").
//
// This panel buys the assembled final item directly for its full gold cost
// via a dedicated `archer_wars_shop_buy_request` server round-trip
// (`systems/shopPurchase.ts`) — a deliberate simplification over Dota's
// native two-step recipe-then-combine flow, since this custom game has no
// UI for browsing/assembling recipe components. `recipeCost` (where present)
// is dossier metadata only and isn't charged separately here.
//
// 2026-07-08 (R9 feedback batch, Items 4+5): added a collapse toggle on this
// sidebar (#ShopPanelToggle) and a big obelisk-opened #ShopWindow modal built
// from the SAME sorted catalog data (see getSortedCatalog()) — both surfaces
// share hover/buy wiring so behavior never drifts between them.
(function () {
    function toBool(value: 0 | 1 | undefined): boolean {
        return value === 1;
    }

    const zoneStatusLabel = $("#ShopPanelZoneStatus") as LabelPanel;
    const itemsContainer = $("#ShopPanelItems");
    if (!zoneStatusLabel || !itemsContainer) return;

    let insideZone = false;
    const localPlayerKey = String(Players.GetLocalPlayer());
    const buyButtons: Button[] = [];
    const windowTiles: Button[] = [];

    // Self-owned hover tooltip (2026-07-07 playtest: no item descriptions on
    // hover — the native DOTAShowAbilityTooltip layer renders nothing in this
    // addon on either test machine). Localizes the SAME addon_*.txt keys the
    // native tooltip would, but into our own always-renderable panel. Shared
    // by both the sidebar rows AND the #ShopWindow tiles.
    const tooltip = $("#ShopTooltip");
    const tooltipName = $("#ShopTooltipName") as LabelPanel;
    const tooltipCost = $("#ShopTooltipCost") as LabelPanel;
    const tooltipDesc = $("#ShopTooltipDesc") as LabelPanel;

    function localizeToken(key: string): string {
        // $.Localize only resolves addon_english.txt tokens with a '#' prefix;
        // a bare key is returned unchanged, so these lookups always fell back
        // (empty descriptions — 2026-07-08 playtest). Missing tokens come back
        // as the '#key' literal.
        const value = $.Localize(`#${key}`);
        return value === `#${key}` || value === key ? "" : value;
    }

    function showTooltip(internalName: string, displayName: string, cost: number, notes: string): void {
        if (!tooltip) return;
        const nameKey = `DOTA_Tooltip_ability_${internalName}`;
        const locName = localizeToken(nameKey);
        const locDesc = localizeToken(`${nameKey}_Description`);
        tooltipName.text = locName !== "" ? locName : displayName;
        tooltipCost.text = `${cost} gold`;
        // Catalog `notes` ride the net table, so the description never depends
        // on the loc file alone.
        let desc = locDesc !== "" ? locDesc : notes;
        // Out-of-zone the Buy buttons/tiles are disabled with no visual reason —
        // read as "cannot select nothing" (2026-07-08 R8 playtest). Spell out
        // the unlock condition right in the card.
        if (!insideZone) {
            desc += "\n\nTo buy: walk into a gold shop ring (map center or west mount).";
        }
        tooltipDesc.text = desc;
        tooltip.visible = true;
        $.Msg(`AW-SHOPTIP ${internalName} name='${tooltipName.text}' descLen=${tooltipDesc.text.length}`);
    }

    function hideTooltip(): void {
        if (tooltip) tooltip.visible = false;
    }

    // ---- #ShopWindow refs (Item 4) ----------------------------------------
    const shopWindow = $("#ShopWindow");
    const shopWindowGrid = $("#ShopWindowGrid");
    const shopWindowZoneLabel = $("#ShopWindowZone") as LabelPanel;
    const shopWindowClose = $("#ShopWindowClose");
    let windowOpen = false;

    function updateWindowZoneLabel(): void {
        if (!shopWindowZoneLabel) return;
        shopWindowZoneLabel.text = insideZone ? "IN SHOP ZONE — buying enabled" : "NOT IN SHOP ZONE — walk into a gold ring to buy";
        shopWindowZoneLabel.SetHasClass("ShopWindow__Zone_Inside", insideZone);
    }

    function setZoneStatus(inside: boolean): void {
        insideZone = inside;
        zoneStatusLabel.text = inside ? "IN SHOP ZONE — buying enabled" : "NOT IN SHOP ZONE";
        zoneStatusLabel.SetHasClass("ShopPanel__ZoneStatus_Inside", inside);
        for (const button of buyButtons) button.enabled = inside;
        for (const tile of windowTiles) tile.enabled = inside;
        updateWindowZoneLabel();
        updateExpanded();
    }

    // The sidebar panel expands while the player is standing in a shop ring —
    // unmistakably different from the idle reference list (wider, brighter,
    // solid gold frame). Obelisk clicks used to also drive this same
    // expansion; as of the R9 batch a click instead opens #ShopWindow (see
    // refreshShopClicked below), so this now tracks insideZone alone.
    function updateExpanded(): void {
        const rootPanel = $("#ShopPanel");
        if (rootPanel) rootPanel.SetHasClass("ShopPanel_Expanded", insideZone);
    }

    // ---- #ShopWindow open/close (Item 4) -----------------------------------
    function closeShopWindow(): void {
        if (!shopWindow || !windowOpen) return;
        windowOpen = false;
        shopWindow.visible = false;
        $.Msg("AW-SHOPWINDOW close");
    }

    function openShopWindow(): void {
        if (!shopWindow) return;
        buildWindowTiles();
        updateWindowZoneLabel();
        if (!windowOpen) {
            windowOpen = true;
            shopWindow.visible = true;
            $.Msg("AW-SHOPWINDOW open");
        }
    }

    if (shopWindowClose) {
        shopWindowClose.SetPanelEvent("onactivate", () => closeShopWindow());
    }

    // Close the window whenever the match leaves active play (persisted-HUD
    // lesson, 2026-07-08: a modal left open/mounted across a state change
    // reads as a stuck UI on the next screen — same family of bug as the
    // EndScreen dark-screen carryover).
    GameEvents.Subscribe("dota_game_state_change", event => {
        if (event.new_state !== DOTA_GameState.DOTA_GAMERULES_STATE_GAME_IN_PROGRESS) closeShopWindow();
    });

    // Click a shop structure → the panel expands (see refreshShopClicked for
    // the query-unit vs selection distinction). Buying stays zone-gated
    // server-side; this is a readability affordance.
    //
    // Panel expands while the player is browsing the shop: standing in a
    // shop ring OR having a shop structure clicked. Clicking a NEUTRAL unit in
    // Dota sets the QUERY unit, not the selection — Players.GetSelectedEntities
    // keeps returning your own hero, so the original selection-only listener
    // never saw the shop (2026-07-07 playtest: "clicking on the shop doesn't
    // show the item store", still broken after the selection-based fix).
    //
    // 2026-07-08 R9 Item 4: query/selecting the obelisk now opens #ShopWindow
    // instead of expanding the sidebar ("route to the window instead of
    // expanding the sidebar" — spec). Deselecting it closes the window again.
    function refreshShopClicked(): void {
        const localPlayer = Players.GetLocalPlayer();
        const query = Players.GetQueryUnit(localPlayer);
        const selection = Players.GetSelectedEntities(localPlayer);
        const inspected = query !== -1 ? query : selection.length > 0 ? selection[0] : -1;
        const isShop = inspected !== -1 && Entities.GetUnitName(inspected) === "npc_archer_shop";
        if (isShop) openShopWindow();
        else closeShopWindow();
    }

    // Shared iteration: both the sidebar rows AND the #ShopWindow tiles are
    // built from this exact sorted list, so the two surfaces never drift.
    function getSortedCatalog() {
        const catalog = CustomNetTables.GetAllTableValues("archer_wars_shop_catalog");
        return catalog.slice().sort((a, b) => a.value.cost - b.value.cost);
    }

    function buildRows(): void {
        itemsContainer!.RemoveAndDeleteChildren();
        buyButtons.length = 0;

        for (const entry of getSortedCatalog()) {
            const internalName = String(entry.key);
            const data = entry.value;

            const row = $.CreatePanel("Panel", itemsContainer!, "ShopRow_" + internalName);
            row.AddClass("ShopPanel__Row");
            // Hover: our self-owned card ONLY. The native DOTAShowAbilityTooltip
            // dispatch that used to fire here spawned a degenerate EMPTY tooltip
            // frame (the "black box" in the 2026-07-08 R7 playtest — native layer
            // draws the frame but never populates it in this addon) which sat on
            // TOP of this populated card and hid it. Keep native out of this path
            // until the layer itself is proven healthy (AW-TIPDUMP probes, hud.ts).
            row.SetPanelEvent("onmouseover", () => {
                showTooltip(internalName, data.displayName, data.cost, data.notes ?? "");
            });
            row.SetPanelEvent("onmouseout", () => {
                hideTooltip();
            });

            const itemImage = $.CreatePanel("DOTAItemImage", row, "ShopRowImage_" + internalName);
            itemImage.AddClass("ShopPanel__RowImage");
            itemImage.itemname = internalName;

            const nameLabel = $.CreatePanel("Label", row, "ShopRowName_" + internalName);
            nameLabel.AddClass("ShopPanel__RowName");
            nameLabel.text = data.displayName;

            const costLabel = $.CreatePanel("Label", row, "ShopRowCost_" + internalName);
            costLabel.AddClass("ShopPanel__RowCost");
            costLabel.text = `${data.cost}g`;

            const buyButton = $.CreatePanel("Button", row, "ShopRowBuy_" + internalName);
            buyButton.AddClass("ShopPanel__RowBuy");
            buyButton.enabled = insideZone;
            const buyLabel = $.CreatePanel("Label", buyButton, "ShopRowBuyLabel_" + internalName);
            buyLabel.text = "Buy";
            buyButton.SetPanelEvent("onactivate", () => {
                GameEvents.SendCustomGameEventToServer("archer_wars_shop_buy_request", { itemName: internalName });
            });

            buyButtons.push(buyButton);
        }
    }

    // ~96px square tiles (Item 4: "big squares and hover it to see the effect
    // before buy") — same hover card + buy request as the sidebar rows, just
    // bigger and gridded. Rebuilt on every open so a mid-match catalog change
    // (there isn't one today, but this matches buildRows()'s own rebuild
    // pattern) is always reflected.
    function buildWindowTiles(): void {
        if (!shopWindowGrid) return;
        shopWindowGrid.RemoveAndDeleteChildren();
        windowTiles.length = 0;

        for (const entry of getSortedCatalog()) {
            const internalName = String(entry.key);
            const data = entry.value;

            const tile = $.CreatePanel("Button", shopWindowGrid, "ShopWindowTile_" + internalName);
            tile.AddClass("ShopWindow__Tile");
            tile.enabled = insideZone;

            // Same self-owned card as the sidebar — native tooltip layer stays
            // out of this path (proven-safe, per spec §Item 4).
            tile.SetPanelEvent("onmouseover", () => {
                showTooltip(internalName, data.displayName, data.cost, data.notes ?? "");
            });
            tile.SetPanelEvent("onmouseout", () => {
                hideTooltip();
            });
            tile.SetPanelEvent("onactivate", () => {
                $.Msg(`AW-SHOPWINDOW buy ${internalName}`);
                GameEvents.SendCustomGameEventToServer("archer_wars_shop_buy_request", { itemName: internalName });
            });

            const itemImage = $.CreatePanel("DOTAItemImage", tile, "ShopWindowTileImage_" + internalName);
            itemImage.AddClass("ShopWindow__TileImage");
            itemImage.itemname = internalName;

            const nameLabel = $.CreatePanel("Label", tile, "ShopWindowTileName_" + internalName);
            nameLabel.AddClass("ShopWindow__TileName");
            nameLabel.text = data.displayName;

            const costLabel = $.CreatePanel("Label", tile, "ShopWindowTileCost_" + internalName);
            costLabel.AddClass("ShopWindow__TileCost");
            costLabel.text = `${data.cost}g`;

            windowTiles.push(tile);
        }
    }

    buildRows();

    // Boot-hide. hud.xml declares visible="false" on #ShopTooltip but the
    // 2026-07-08 AW-TIPDUMP smoke probe showed the panel visible=true with
    // empty labels at t+31 with ZERO interaction — the compiled-in attribute
    // is not applied at runtime for this panel (VM and Mac both). That
    // boot-visible empty panel is the persistent "black box" from the R7
    // playtest. JS owns visibility from the first frame instead — same for
    // #ShopWindow below.
    hideTooltip();
    if (shopWindow) shopWindow.visible = false;

    const initialZone = CustomNetTables.GetTableValue("archer_wars_shop", localPlayerKey);
    setZoneStatus(initialZone ? toBool(initialZone.insideShopZone) : false);

    CustomNetTables.SubscribeNetTableListener("archer_wars_shop", (_table, key, value) => {
        if (String(key) === localPlayerKey) setZoneStatus(toBool(value.insideShopZone));
    });

    GameEvents.Subscribe("dota_player_update_query_unit", refreshShopClicked);
    GameEvents.Subscribe("dota_player_update_selected_unit", refreshShopClicked);

    // ---- Sidebar collapse toggle (2026-07-08 R9 Item 5) --------------------
    // Session-local only (not persisted); default expanded (current behavior
    // preserved). Collapsed state keeps the header — zone status + toggle —
    // visible; only the item list + zone hint hide (CSS: .ShopPanel_Collapsed).
    (function () {
        const toggleButton = $("#ShopPanelToggle");
        const toggleLabel = $("#ShopPanelToggleLabel") as LabelPanel;
        const rootPanel = $("#ShopPanel");
        if (!toggleButton || !toggleLabel || !rootPanel) return;

        let collapsed = false;

        function applyCollapsed(): void {
            rootPanel!.SetHasClass("ShopPanel_Collapsed", collapsed);
            toggleLabel.text = collapsed ? "SHOP ▸" : "SHOP ▾";
        }

        toggleButton.SetPanelEvent("onactivate", () => {
            collapsed = !collapsed;
            applyCollapsed();
            $.Msg(`AW-SHOPTOGGLE collapsed=${collapsed}`);
        });

        applyCollapsed();
    })();

    // Render self-test (AW-SHOPTIPSTATE): drive the exact hover path once at
    // t+33 so the headless smoke log — and a live screenshot — carries proof of
    // whether the populated tooltip actually draws (text heights > 0) or the
    // labels lay out empty. Flashes for 0.6s, then hides itself.
    $.Schedule(33, () => {
        const probeItem = "item_archer_ward";
        const entry = CustomNetTables.GetTableValue("archer_wars_shop_catalog", probeItem);
        $.Msg(`AW-SHOPCAT ${probeItem} ${JSON.stringify(entry)}`);
        showTooltip(
            probeItem,
            entry ? entry.displayName : "?",
            entry ? entry.cost : 0,
            entry ? (entry.notes ?? "") : ""
        );
        $.Schedule(0.6, () => {
            $.Msg(
                `AW-SHOPTIPSTATE vis=${tooltip ? tooltip.visible : "null"} name='${tooltipName.text}' ` +
                    `nameH=${tooltipName.actuallayoutheight} cost='${tooltipCost.text}' ` +
                    `desc='${tooltipDesc.text}' descH=${tooltipDesc.actuallayoutheight} ` +
                    `tipW=${tooltip ? tooltip.actuallayoutwidth : -1} tipH=${tooltip ? tooltip.actuallayoutheight : -1}`
            );
            hideTooltip();
        });
    });
})();
