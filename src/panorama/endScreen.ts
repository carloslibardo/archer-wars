// Winner announcement: shown once GameRules reaches POST_GAME. Detected
// purely from the engine's own state machine (`dota_game_state_change` +
// `Game.GetGameWinner()`) rather than a bespoke server->client event — Dota
// already transitions to POST_GAME automatically when the server calls
// `GameRules:SetGameWinner()` (which `GameMode.onEntityKilled` already does
// at 20 kills), so no additional vscripts edit is needed for this panel.
(function () {
    const panel = $("#EndScreenPanel");
    const winnerNameLabel = $("#EndScreenWinnerName") as LabelPanel;
    const winnerKillsLabel = $("#EndScreenWinnerKills") as LabelPanel;
    if (!panel || !winnerNameLabel || !winnerKillsLabel) return;

    function findWinningPlayer(): PlayerID | undefined {
        const winningTeam = Game.GetGameWinner();
        for (let playerId = 0; playerId < Players.GetMaxPlayers(); playerId++) {
            if (!Players.IsValidPlayerID(playerId as PlayerID)) continue;
            if (Players.GetTeam(playerId as PlayerID) === winningTeam) return playerId as PlayerID;
        }
        return undefined;
    }

    function showEndScreen(): void {
        const winner = findWinningPlayer();

        if (winner !== undefined) {
            winnerNameLabel.text = `${Players.GetPlayerName(winner)} WINS!`;
            const scoreEntry = CustomNetTables.GetTableValue("archer_wars_score", String(winner));
            winnerKillsLabel.text = scoreEntry ? `${scoreEntry.kills} kills` : "";
        } else {
            winnerNameLabel.text = "GAME OVER";
            winnerKillsLabel.text = "";
        }

        panel!.visible = true;
    }

    GameEvents.Subscribe("dota_game_state_change", event => {
        if (event.new_state === DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME) showEndScreen();
    });
})();
