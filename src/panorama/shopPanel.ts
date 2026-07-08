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

    // Self-owned hover tooltip (2026-07-07 playtest: no item descriptions on
    // hover — the native DOTAShowAbilityTooltip layer renders nothing in this
    // addon on either test machine). Localizes the SAME addon_*.txt keys the
    // native tooltip would, but into our own always-renderable panel.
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
        // Out-of-zone the Buy buttons are disabled with no visual reason —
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

    function setZoneStatus(inside: boolean): void {
        insideZone = inside;
        zoneStatusLabel.text = inside ? "IN SHOP ZONE — buying enabled" : "NOT IN SHOP ZONE";
        zoneStatusLabel.SetHasClass("ShopPanel__ZoneStatus_Inside", inside);
        for (const button of buyButtons) button.enabled = inside;
        updateExpanded();
    }

    // The panel expands while the player is browsing the shop: standing in a
    // shop ring OR having a shop structure clicked. Clicking a NEUTRAL unit in
    // Dota sets the QUERY unit, not the selection — Players.GetSelectedEntities
    // keeps returning your own hero, so the original selection-only listener
    // never saw the shop (2026-07-07 playtest: "clicking on the shop doesn't
    // show the item store", still broken after the selection-based fix).
    let shopClicked = false;

    function updateExpanded(): void {
        const rootPanel = $("#ShopPanel");
        if (rootPanel) rootPanel.SetHasClass("ShopPanel_Expanded", shopClicked || insideZone);
    }

    function refreshShopClicked(): void {
        const localPlayer = Players.GetLocalPlayer();
        const query = Players.GetQueryUnit(localPlayer);
        const selection = Players.GetSelectedEntities(localPlayer);
        const inspected = query !== -1 ? query : selection.length > 0 ? selection[0] : -1;
        shopClicked = inspected !== -1 && Entities.GetUnitName(inspected) === "npc_archer_shop";
        updateExpanded();
    }

    function buildRows(): void {
        itemsContainer!.RemoveAndDeleteChildren();
        buyButtons.length = 0;

        const catalog = CustomNetTables.GetAllTableValues("archer_wars_shop_catalog");
        const sortedByCost = catalog.slice().sort((a, b) => a.value.cost - b.value.cost);

        for (const entry of sortedByCost) {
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

    buildRows();

    // Boot-hide. hud.xml declares visible="false" on #ShopTooltip but the
    // 2026-07-08 AW-TIPDUMP smoke probe showed the panel visible=true with
    // empty labels at t+31 with ZERO interaction — the compiled-in attribute
    // is not applied at runtime for this panel (VM and Mac both). That
    // boot-visible empty panel is the persistent "black box" from the R7
    // playtest. JS owns visibility from the first frame instead.
    hideTooltip();

    const initialZone = CustomNetTables.GetTableValue("archer_wars_shop", localPlayerKey);
    setZoneStatus(initialZone ? toBool(initialZone.insideShopZone) : false);

    CustomNetTables.SubscribeNetTableListener("archer_wars_shop", (_table, key, value) => {
        if (String(key) === localPlayerKey) setZoneStatus(toBool(value.insideShopZone));
    });

    // Click a shop structure → the panel expands (see refreshShopClicked for
    // the query-unit vs selection distinction). Buying stays zone-gated
    // server-side; this is a readability affordance.
    GameEvents.Subscribe("dota_player_update_query_unit", refreshShopClicked);
    GameEvents.Subscribe("dota_player_update_selected_unit", refreshShopClicked);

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
