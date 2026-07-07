// Kit card — self-owned ability-description panel (2026-07-07 playtest: the
// native ability tooltip layer renders NOTHING in this addon on hover, on both
// test machines, while other custom games work — root cause still open). Same
// mitigation pattern as the shop panel's ShopTooltip: localize the exact
// addon_*.txt keys the native tooltip would and render them in our own panel.
//
// Hovering (or clicking) the "SKILLS" pill under the local-player strip builds
// one row per current ability — rebuilt on every open so a mid-game class
// change (ClassSelect) is always reflected.
(function () {
    const button = $("#KitCardButton");
    const card = $("#KitCard");
    if (!button || !card) return;

    const MAX_ABILITY_SLOTS = 9;

    function localizeOr(key: string, fallback: string): string {
        const value = $.Localize(key);
        return value === key ? fallback : value;
    }

    function buildCard(): void {
        card!.RemoveAndDeleteChildren();

        const hero = Players.GetPlayerHeroEntityIndex(Players.GetLocalPlayer());
        if (hero === -1) return;

        for (let slot = 0; slot < MAX_ABILITY_SLOTS; slot++) {
            const ability = Entities.GetAbility(hero, slot);
            if (ability === -1) continue;
            const name = Abilities.GetAbilityName(ability);
            // Skip engine filler + talents — only real kit abilities get rows.
            if (!name || name.startsWith("generic_") || name.startsWith("special_bonus")) continue;

            const row = $.CreatePanel("Panel", card!, "KitCardRow_" + slot);
            row.AddClass("KitCard__Row");

            const image = $.CreatePanel("DOTAAbilityImage", row, "KitCardImage_" + slot);
            image.AddClass("KitCard__Image");
            image.abilityname = name;

            const textColumn = $.CreatePanel("Panel", row, "KitCardText_" + slot);
            textColumn.AddClass("KitCard__Text");

            const nameLabel = $.CreatePanel("Label", textColumn, "KitCardName_" + slot);
            nameLabel.AddClass("KitCard__Name");
            nameLabel.text = localizeOr(`DOTA_Tooltip_ability_${name}`, name);

            const descLabel = $.CreatePanel("Label", textColumn, "KitCardDesc_" + slot);
            descLabel.AddClass("KitCard__Desc");
            descLabel.text = localizeOr(`DOTA_Tooltip_ability_${name}_Description`, "");
        }
    }

    function show(): void {
        buildCard();
        card!.visible = true;
    }

    function hide(): void {
        card!.visible = false;
    }

    button.SetPanelEvent("onmouseover", show);
    button.SetPanelEvent("onmouseout", hide);
    // Click toggles it sticky for reading long descriptions.
    button.SetPanelEvent("onactivate", () => (card!.visible ? hide() : show()));
})();
