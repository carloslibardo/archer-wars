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
    // Dota's default cast keys by kit slot — matches this mode's fixed layout
    // (Q Arrow | W class shot | E Locate | D Fade | F class utility | R ult).
    const SLOT_KEYS = ["Q", "W", "E", "D", "F", "R"];

    function localizeOr(key: string, fallback: string): string {
        // $.Localize only resolves addon_english.txt tokens with a '#' prefix;
        // a bare key is returned unchanged, so every lookup here silently fell
        // through to its fallback ("" for descriptions — the 2026-07-08
        // "skills card shows nothing on hover" playtest report). A missing
        // token comes back as the '#key' literal.
        const value = $.Localize(`#${key}`);
        return value === `#${key}` || value === key || value === "" ? fallback : value;
    }

    // The bottom-HUD portrait unit is what the player is actually reading the
    // kit of; GetPlayerHeroEntityIndex alone returned -1 in playtests faster
    // than the hero handle propagated, leaving the card permanently empty.
    function resolveKitUnit(): EntityIndex {
        const players = Players as typeof Players & { GetLocalPlayerPortraitUnit?: () => EntityIndex };
        const portrait = players.GetLocalPlayerPortraitUnit ? players.GetLocalPlayerPortraitUnit() : -1;
        if (portrait !== -1) return portrait;
        return Players.GetPlayerHeroEntityIndex(Players.GetLocalPlayer());
    }

    function hotkeyFor(ability: AbilityEntityIndex, slot: number): string {
        const abilities = Abilities as typeof Abilities & { GetKeybind?: (a: AbilityEntityIndex) => string };
        const bound = abilities.GetKeybind ? abilities.GetKeybind(ability) : "";
        return bound && bound.length > 0 ? bound : SLOT_KEYS[slot] ?? "";
    }

    function addDiagRow(message: string): void {
        const diag = $.CreatePanel("Label", card!, "KitCardDiag");
        diag.AddClass("KitCard__Diag");
        diag.text = message;
        $.Msg(`AW-KITCARD ${message}`);
    }

    function buildCard(): void {
        card!.RemoveAndDeleteChildren();

        const hero = resolveKitUnit();
        if (hero === -1) {
            // Keep the card self-explaining instead of a bare black box — the
            // player (and the next playtest screenshot) sees WHY it's empty.
            addDiagRow("No hero yet — re-open after your archer spawns.");
            return;
        }

        let rows = 0;
        for (let slot = 0; slot < MAX_ABILITY_SLOTS; slot++) {
            const ability = Entities.GetAbility(hero, slot);
            if (ability === -1) continue;
            const name = Abilities.GetAbilityName(ability);
            // Skip engine filler + talents — only real kit abilities get rows.
            if (!name || name.startsWith("generic_") || name.startsWith("special_bonus")) continue;

            const row = $.CreatePanel("Panel", card!, "KitCardRow_" + slot);
            row.AddClass("KitCard__Row");

            const hotkeyLabel = $.CreatePanel("Label", row, "KitCardKey_" + slot);
            hotkeyLabel.AddClass("KitCard__Hotkey");
            hotkeyLabel.text = hotkeyFor(ability, slot);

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
            rows++;
            $.Msg(`AW-KITCARD slot=${slot} ability=${name} name='${nameLabel.text}' descLen=${descLabel.text.length}`);
        }

        if (rows === 0) {
            addDiagRow(`No readable abilities (hero entindex ${hero}).`);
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
