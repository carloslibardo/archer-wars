// War3-legacy class-select overlay (original Archer Wars onboarding): there
// is no Dota hero-selection grid (the server forces everyone onto the default
// archer via SetCustomGameForceHero), so this full-screen overlay is how a
// player actually chooses their class. It appears as soon as the match is
// loading/live and stays until the player clicks a card; the server
// (`systems/classSelect.ts`) validates the pick, swaps the hero, and answers
// with `archer_wars_class_locked`, which hides the overlay for good.
(function () {
    const panel = $("#ClassSelectPanel");
    if (!panel) return;

    let locked = false;

    // Card panel id -> internal custom-hero unit name
    // (mirrors `systems/heroPick.ts#ALLOWED_ARCHER_HEROES`).
    const CARDS: { [panelId: string]: string } = {
        ClassCardAssault: "npc_dota_hero_windrunner_custom",
        ClassCardSniper: "npc_dota_hero_mirana_custom",
        ClassCardShadow: "npc_dota_hero_drow_ranger_custom",
        ClassCardDemolitionist: "npc_dota_hero_clinkz_custom",
    };

    for (const panelId of Object.keys(CARDS)) {
        const card = $("#" + panelId);
        if (!card) continue;
        card.SetPanelEvent("onactivate", () => {
            $.Msg(`[CS] click ${panelId} locked=${locked}`);
            if (locked) return;
            GameEvents.SendCustomGameEventToServer("archer_wars_class_select", {
                heroName: CARDS[panelId],
            });
            $.Msg(`[CS] sent archer_wars_class_select ${CARDS[panelId]}`);
        });
        $.Msg(`[CS] wired ${panelId}`);
    }

    // Debug (click-bug evidence, 2026-07-05): if a click lands in the WORLD
    // instead of a card, this callback fires — discriminates "panel not hit"
    // from "input never reached Panorama". Returning false leaves the click
    // unconsumed. Remove with the heartbeat once the click path is proven.
    GameUI.SetMouseCallback((event, button) => {
        if (event === "pressed") $.Msg(`[CS] world-mouse pressed button=${button} state=${Game.GetState()}`);
        return false;
    });

    // Tier-locked cards: heroName + panel-id of the progress label.
    const TIER_CARDS: { [panelId: string]: { heroName: string; atKills: number; progressLabelId: string } } = {
        ClassCardRanger: { heroName: "npc_dota_hero_ranger_custom", atKills: 25, progressLabelId: "ClassCardRangerProgress" },
        ClassCardTrapper: { heroName: "npc_dota_hero_trapper_custom", atKills: 200, progressLabelId: "ClassCardTrapperProgress" },
        ClassCardDeadeye: { heroName: "npc_dota_hero_deadeye_custom", atKills: 500, progressLabelId: "ClassCardDeadeyeProgress" },
    };

    function myProgress(): { lifetimeKills: number; unlocks: Record<string, 1> } | undefined {
        const entry = CustomNetTables.GetTableValue("archer_wars_progress", String(Players.GetLocalPlayer()));
        if (!entry) return undefined;
        return { lifetimeKills: entry.lifetimeKills, unlocks: entry.unlocks || {} };
    }

    function refreshTierCards(): void {
        const progress = myProgress();
        for (const panelId of Object.keys(TIER_CARDS)) {
            const card = $("#" + panelId);
            if (!card) continue;
            const meta = TIER_CARDS[panelId];
            const unlocked = !!(progress && progress.unlocks[meta.heroName]);
            card.SetHasClass("ClassSelect__Card_Locked", !unlocked);
            const label = $("#" + meta.progressLabelId) as LabelPanel | null;
            if (label) {
                label.text = unlocked ? "" : `Your lifetime kills: ${progress ? progress.lifetimeKills : 0} / ${meta.atKills}`;
            }
        }
    }

    for (const panelId of Object.keys(TIER_CARDS)) {
        const card = $("#" + panelId);
        if (!card) continue;
        card.SetPanelEvent("onactivate", () => {
            $.Msg(`[CS] click ${panelId} locked=${locked}`);
            if (locked) return;
            const meta = TIER_CARDS[panelId];
            const progress = myProgress();
            if (!progress || !progress.unlocks[meta.heroName]) return; // locked: click is inert (server would deny anyway)
            GameEvents.SendCustomGameEventToServer("archer_wars_class_select", { heroName: meta.heroName });
            $.Msg(`[CS] sent archer_wars_class_select ${meta.heroName}`);
        });
        $.Msg(`[CS] wired ${panelId}`);
    }

    CustomNetTables.SubscribeNetTableListener("archer_wars_progress", () => refreshTierCards());
    refreshTierCards();

    function lockIn(): void {
        locked = true;
        panel!.visible = false;
    }

    GameEvents.Subscribe("archer_wars_class_locked", () => lockIn());

    // Net-table backstop: the confirmation event is fire-once and can land
    // before this HUD finishes loading (seen in the headless smoke), so the
    // server also persists the lock as state — check it now and on change.
    function checkLockedTable(): void {
        const entry = CustomNetTables.GetTableValue("archer_wars_class", String(Players.GetLocalPlayer()));
        if (entry) lockIn();
    }
    CustomNetTables.SubscribeNetTableListener("archer_wars_class", (_table, key) => {
        if (key === String(Players.GetLocalPlayer())) lockIn();
    });

    function updateVisibility(): void {
        checkLockedTable();
        // Spectators (unseated clients — e.g. the headless smoke's local
        // client after bots fill every slot) have no class to pick.
        const localId = Players.GetLocalPlayer();
        const isSeatedPlayer = localId !== -1 && Players.IsValidPlayerID(localId);
        const state = Game.GetState();
        panel!.visible =
            !locked &&
            isSeatedPlayer &&
            state >= DOTA_GameState.DOTA_GAMERULES_STATE_PRE_GAME &&
            state < DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME;
    }

    GameEvents.Subscribe("dota_game_state_change", () => updateVisibility());

    // Poll backstop: the lock can be written to the net table during a window
    // with no `dota_game_state_change` (e.g. an auto-pick landing mid-PRE_GAME,
    // seen in the headless smoke) and the subscribe listener can miss a write
    // that lands before this HUD finishes loading. Re-evaluating on a light
    // 0.25s schedule closes both races; it stops itself once the pick locks.
    let pollTick = 0;
    function poll(): void {
        updateVisibility();
        // Diagnostic heartbeat (~2s): every input to the visibility decision,
        // so a headless smoke log shows exactly why the overlay is shown/hidden.
        if (pollTick % 8 === 0) {
            const localId = Players.GetLocalPlayer();
            const entry = CustomNetTables.GetTableValue("archer_wars_class", String(localId));
            $.Msg(
                `[CS] localId=${localId} valid=${Players.IsValidPlayerID(localId)} ` +
                    `state=${Game.GetState()} entry=${entry ? entry.heroName : "none"} ` +
                    `locked=${locked} visible=${panel!.visible}`,
            );
        }
        pollTick++;
        if (!locked) $.Schedule(0.25, poll);
    }
    poll();
})();
