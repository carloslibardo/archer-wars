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
            if (locked) return;
            GameEvents.SendCustomGameEventToServer("archer_wars_class_select", {
                heroName: CARDS[panelId],
            });
        });
    }

    GameEvents.Subscribe("archer_wars_class_locked", () => {
        locked = true;
        panel!.visible = false;
    });

    function updateVisibility(): void {
        const state = Game.GetState();
        panel!.visible =
            !locked &&
            state >= DOTA_GameState.DOTA_GAMERULES_STATE_PRE_GAME &&
            state < DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME;
    }

    GameEvents.Subscribe("dota_game_state_change", () => updateVisibility());
    updateVisibility();
})();
