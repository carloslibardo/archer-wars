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

    function setZoneStatus(inside: boolean): void {
        insideZone = inside;
        zoneStatusLabel.text = inside ? "IN SHOP ZONE — buying enabled" : "NOT IN SHOP ZONE";
        zoneStatusLabel.SetHasClass("ShopPanel__ZoneStatus_Inside", inside);
        for (const button of buyButtons) button.enabled = inside;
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
            // Native item tooltip (name + Description + AbilityValues rows from
            // addon_*.txt) on hover — items reuse the ability-tooltip event.
            row.SetPanelEvent("onmouseover", () => {
                $.DispatchEvent("DOTAShowAbilityTooltip", row, internalName);
            });
            row.SetPanelEvent("onmouseout", () => {
                $.DispatchEvent("DOTAHideAbilityTooltip", row);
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

    const initialZone = CustomNetTables.GetTableValue("archer_wars_shop", localPlayerKey);
    setZoneStatus(initialZone ? toBool(initialZone.insideShopZone) : false);

    CustomNetTables.SubscribeNetTableListener("archer_wars_shop", (_table, key, value) => {
        if (String(key) === localPlayerKey) setZoneStatus(toBool(value.insideShopZone));
    });
})();
