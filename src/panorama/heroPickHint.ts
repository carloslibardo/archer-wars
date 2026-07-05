// Hero-selection-only hint: names the 4 playable archers (design spec §1),
// and shows a toast when the server force-swaps a disallowed pick
// (`systems/heroPick.ts`). This is an informational nudge layered on top of
// Dota's default hero-picker grid, not a replacement for it — the actual
// grid still shows every stock hero (see the Plan 3 doc's flagged runtime
// risk: a true grid restriction needs a full custom hero-select screen,
// out of scope for this pass). Enforcement stays server-side in HeroPick.
(function () {
    const TOAST_SECONDS = 6;

    // Mirrors `src/vscripts/systems/heroPick.ts#ALLOWED_ARCHER_HEROES`.
    const ARCHER_DISPLAY_NAMES: { [internalName: string]: string } = {
        npc_dota_hero_windrunner: "Assault",
        npc_dota_hero_mirana: "Sniper",
        npc_dota_hero_drow_ranger: "Shadow",
        npc_dota_hero_clinkz: "Demolitionist",
        npc_dota_hero_hoodwink: "Ranger",
        npc_dota_hero_medusa: "Trapper",
        npc_dota_hero_sniper: "Deadeye",
    };

    const hintPanel = $("#HeroPickHintPanel");
    const toastPanel = $("#HeroPickHintToast");
    const toastLabel = $("#HeroPickHintToastLabel") as LabelPanel;
    if (!hintPanel || !toastPanel || !toastLabel) return;

    GameEvents.Subscribe("dota_game_state_change", event => {
        hintPanel!.visible = event.new_state === DOTA_GameState.DOTA_GAMERULES_STATE_HERO_SELECTION;
    });

    GameEvents.Subscribe("archer_wars_hero_pick_denied", event => {
        const fallbackName = ARCHER_DISPLAY_NAMES[event.fallbackHero] ?? "an archer";
        toastLabel.text = `Only the 4 archers are playable — you've been switched to ${fallbackName}.`;
        toastPanel!.visible = true;
        $.Schedule(TOAST_SECONDS, () => {
            toastPanel!.visible = false;
        });
    });
})();
