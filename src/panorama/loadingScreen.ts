// Fullscreen animated loading overlay (design spec 2026-07-07 §A). Lives inside
// the shared Hud CustomUIElement so it is present during the loading / custom-
// game-setup states, and hides itself once gameplay begins. Reads the local
// player's cross-match profile from `archer_wars_progress` (populated early by
// the CUSTOM_GAME_SETUP fetch) and fades the lifetime-stats panel in when it
// lands. Fail-open: with no profile the stats panel stays in its placeholder.
(function () {
    const root = $("#LoadingScreen");
    const statsPanel = $("#LoadingStats");
    const tierLabel = $("#LoadingTier") as LabelPanel;
    const killsLabel = $("#LoadingLifetimeKills") as LabelPanel;
    const winsLabel = $("#LoadingWins") as LabelPanel;
    if (!root || !statsPanel || !tierLabel || !killsLabel || !winsLabel) return;

    function renderStats(): void {
        const entry = CustomNetTables.GetTableValue(
            "archer_wars_progress",
            String(Players.GetLocalPlayer()),
        );
        if (!entry) return; // fail-open: keep the placeholder shimmer
        tierLabel.text = entry.tier;
        killsLabel.text = String(entry.lifetimeKills);
        winsLabel.text = String(entry.wins);
        statsPanel?.SetHasClass("LoadingStats_Ready", true);
    }

    function updateVisibility(): void {
        const started =
            Game.GetState() >= DOTA_GameState.DOTA_GAMERULES_STATE_PRE_GAME;
        root!.SetHasClass("LoadingScreen_Hidden", started);
    }

    renderStats();
    updateVisibility();

    CustomNetTables.SubscribeNetTableListener("archer_wars_progress", () => renderStats());
    GameEvents.Subscribe("game_rules_state_change", () => updateVisibility());
})();
