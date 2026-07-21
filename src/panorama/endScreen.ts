// Winner announcement: shown once GameRules reaches POST_GAME. Detected
// purely from the engine's own state machine (`dota_game_state_change` +
// `Game.GetGameWinner()`) rather than a bespoke server->client event — Dota
// already transitions to POST_GAME automatically when the server calls
// `GameRules:SetGameWinner()` (which `GameMode.onEntityKilled` already does
// once the effective kill target is reached — GameMode.ts's KILLS_TO_WIN, or
// the lower `archer_wars_e2e_kills` override), so no additional vscripts edit
// is needed for this panel. It shows the winner's own kill count, not the
// target, so it needs no archer_wars_rules read.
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

        // Cross-match progression delta for the LOCAL player (absent when the
        // match was unranked or the backend was down — show nothing then).
        const localId = Players.GetLocalPlayer();
        const delta = CustomNetTables.GetTableValue("archer_wars_progress_result", String(localId));
        if (delta && delta.killsDelta > 0 && !$("#EndScreenProgress")) {
            const line = $.CreatePanel("Label", panel!, "EndScreenProgress");
            line.AddClass("EndScreen__Progress");
            const toNext =
                delta.nextTierName !== ""
                    ? ` — ${delta.lifetimeKills}/${delta.nextTierAt} to ${delta.nextTierName}`
                    : "";
            (line as LabelPanel).text =
                `+${delta.killsDelta} lifetime kills (${delta.tier}${delta.tierUp === 1 ? " — TIER UP!" : ""})${toNext}`;
        }

        $.Msg(`AW-ENDSCREEN show state=${Game.GetState()} winner=${winner}`);
        panel!.visible = true;
    }

    // Reset when a match is (re)starting: the HUD instance can survive a
    // rematch/restart in the same lobby, so without this the previous match's
    // end screen — a fullscreen 75%-black panel — stays mounted over the new
    // match (2026-07-08 playtest: dark screen + dead hover from first second).
    function hideEndScreen(): void {
        if (!panel!.visible) return;
        $.Msg(`AW-ENDSCREEN hide state=${Game.GetState()}`);
        panel!.visible = false;
        const progress = $("#EndScreenProgress");
        if (progress) progress.DeleteAsync(0); // stale guard also blocked next match's line
    }

    GameEvents.Subscribe("dota_game_state_change", event => {
        if (event.new_state === DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME) showEndScreen();
        else hideEndScreen();
    });

    // Belt-and-suspenders for the persisted-HUD case where no state-change
    // event fires after the rematch: hide at load if we are mid-match.
    if (Game.GetState() < DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME) hideEndScreen();

    // The result net table is written asynchronously after POST_GAME (HTTP
    // round-trip) — re-show so a late write still lands on the end screen.
    CustomNetTables.SubscribeNetTableListener("archer_wars_progress_result", () => {
        if (Game.GetState() === DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME && !$("#EndScreenProgress")) {
            showEndScreen();
        }
    });
})();
