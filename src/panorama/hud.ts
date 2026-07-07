// Root bootstrap for the "Hud" CustomUIElement (content/panorama/layout/custom_game/hud.xml).
// Each feature panel (killboard, localHud, shopPanel, heroPickHint, endScreen)
// is a separate file/IIFE included alongside this one — see hud.xml's
// <scripts> block. This file exists only to confirm the Hud loaded; it holds
// no panel-specific logic.
$.Msg("Archer Wars Hud loaded");

// Localization + hero-handle diagnostics, readable in the headless smoke's
// console log (2026-07-08 "empty skills card / empty item tooltip" report).
// Kept cheap: two probes at load, one delayed re-probe once heroes exist.
(function () {
    function probe(tag: string): void {
        const bare = $.Localize("DOTA_Tooltip_ability_archer_arrow");
        const hashed = $.Localize("#DOTA_Tooltip_ability_archer_arrow");
        const localPlayer = Players.GetLocalPlayer();
        const hero = Players.GetPlayerHeroEntityIndex(localPlayer);
        $.Msg(`AW-DIAG ${tag} locBare='${bare}' locHash='${hashed}' player=${localPlayer} heroIdx=${hero}`);
    }
    probe("boot");
    $.Schedule(30, () => probe("t+30"));
})();
