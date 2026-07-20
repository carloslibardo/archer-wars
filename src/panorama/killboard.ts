// Always-visible leaderboard: every player, sorted by kills descending,
// highlighting the local player and the current leader, with progress
// toward the 20-kill win condition (design spec §1).
(function () {
    // Fallback only — must match GameMode.ts's KILLS_TO_WIN. The EFFECTIVE
    // target arrives on the `archer_wars_rules` net table (e2e runs lower it via
    // `archer_wars_e2e_kills`, and the HUD used to keep saying 20 while the match
    // ended at 3). Panorama files load as plain scripts and cannot import the
    // constant, so the value is plumbed through a net table instead.
    const DEFAULT_KILLS_TO_WIN = 20;
    let killsToWin = DEFAULT_KILLS_TO_WIN;

    function readKillsToWin(): number {
        const row = CustomNetTables.GetTableValue("archer_wars_rules", "match");
        const value = row ? row.killsToWin : undefined;
        return typeof value === "number" && value > 0 ? value : DEFAULT_KILLS_TO_WIN;
    }

    const rowsContainer = $("#KillboardRows");
    const titleLabel = $("#KillboardTitle") as LabelPanel;
    if (!rowsContainer || !titleLabel) return;

    // playerId -> kills. Populated from the `archer_wars_score` net table
    // (written by GameMode.onEntityKilled), never computed locally.
    const killsByPlayer: { [playerId: number]: number } = {};

    function validPlayerIds(): number[] {
        const ids: number[] = [];
        for (let playerId = 0; playerId < Players.GetMaxPlayers(); playerId++) {
            if (Players.IsValidPlayerID(playerId as PlayerID)) ids.push(playerId);
        }
        return ids;
    }

    // Internal hero unit name (e.g. "npc_dota_hero_windrunner") for the
    // HeroImage's `heroname` attribute — avoids depending on the engine's
    // auto-assigned numeric HeroID, which this addon never pins explicitly.
    function heroInternalName(playerId: number): string | undefined {
        const heroEntIndex = Players.GetPlayerHeroEntityIndex(playerId as PlayerID);
        if (!Entities.IsValidEntity(heroEntIndex)) return undefined;
        const name = Entities.GetUnitName(heroEntIndex);
        return name.length > 0 ? name : undefined;
    }

    function render(): void {
        rowsContainer!.RemoveAndDeleteChildren();

        const localPlayer = Players.GetLocalPlayer();
        const sorted = validPlayerIds().sort((a, b) => (killsByPlayer[b] ?? 0) - (killsByPlayer[a] ?? 0));
        const leaderKills = sorted.length > 0 ? killsByPlayer[sorted[0]] ?? 0 : 0;

        titleLabel!.text =
            leaderKills > 0
                ? `Leader: ${Players.GetPlayerName(sorted[0] as PlayerID)} (${leaderKills} / ${killsToWin})`
                : `First to ${killsToWin} kills wins`;

        for (const playerId of sorted) {
            const kills = killsByPlayer[playerId] ?? 0;

            const row = $.CreatePanel("Panel", rowsContainer!, "KillboardRow" + playerId);
            row.AddClass("Killboard__Row");
            row.SetHasClass("Killboard__Row_Local", playerId === localPlayer);
            row.SetHasClass("Killboard__Row_Leader", kills > 0 && kills === leaderKills);

            const heroImage = $.CreatePanel("DOTAHeroImage", row, "KillboardHero" + playerId);
            heroImage.AddClass("Killboard__RowHeroImage");
            heroImage.heroimagestyle = "icon";
            const heroName = heroInternalName(playerId);
            if (heroName) heroImage.heroname = heroName;

            // Cross-match tier chip (W/B/S/G/D) from the progression profile.
            // Absent entry = backend down or bot — show no badge (fail-open).
            const progressEntry = CustomNetTables.GetTableValue("archer_wars_progress", String(playerId));
            if (progressEntry) {
                const badge = $.CreatePanel("Label", row, "KillboardTier" + playerId);
                badge.AddClass("Killboard__TierBadge");
                badge.AddClass("Killboard__TierBadge_" + progressEntry.tier);
                (badge as LabelPanel).text = progressEntry.tier.substring(0, 1); // W/B/S/G/D chip
            }

            const nameLabel = $.CreatePanel("Label", row, "KillboardName" + playerId);
            nameLabel.AddClass("Killboard__RowName");
            nameLabel.text = Players.GetPlayerName(playerId as PlayerID);

            const killsLabel = $.CreatePanel("Label", row, "KillboardKills" + playerId);
            killsLabel.AddClass("Killboard__RowKills");
            killsLabel.text = `${kills} / ${killsToWin}`;
        }
    }

    killsToWin = readKillsToWin();
    CustomNetTables.SubscribeNetTableListener("archer_wars_rules", () => {
        killsToWin = readKillsToWin();
        render();
    });

    // Initial paint from whatever the table already holds (covers a panel
    // that attaches after kills have already happened, e.g. on script_reload).
    for (const entry of CustomNetTables.GetAllTableValues("archer_wars_score")) {
        killsByPlayer[Number(entry.key)] = entry.value.kills;
    }
    render();

    CustomNetTables.SubscribeNetTableListener("archer_wars_score", (_table, key, value) => {
        killsByPlayer[Number(key)] = value.kills;
        render();
    });

    // Progression profiles arrive asynchronously (backend HTTP round-trip at
    // match start) — repaint so tier badges appear once they land.
    CustomNetTables.SubscribeNetTableListener("archer_wars_progress", () => render());

    // Net-table pushes cover kill-count changes; this slower poll additionally
    // refreshes hero icons/names (a player can pick or respawn without any
    // new kill event firing) and lets newly-valid player slots appear.
    (function reRenderTick() {
        render();
        $.Schedule(2.0, reRenderTick);
    })();
})();
