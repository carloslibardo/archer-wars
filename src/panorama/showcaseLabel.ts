// Client-side skill-showcase caption + camera for the tools recording.
// systems/skillShowcase.ts publishes a per-cast row to the archer_wars_showcase
// net table (singleton key "cast"): {x,y} = the CASTER's look-at point (so the
// caster is centred, not the victim), plus the class/ability/hotkey label text.
// This moves the recording camera there and shows a large caption, so the
// recording reads as "SHADOW · Hook (W)" etc.
//
// Camera moves via GameUI.SetCameraPositionFromLateralLookAtPosition — the same
// client-side call cameraDirector.ts/cameraClamp.ts use; server SetCameraTarget
// does NOT move the tools host camera. Inert in normal play: no "cast" row ->
// panel stays hidden and the camera is never touched.
(() => {
    const TICK = 0.2;
    let lastT = -1;

    const panel = $("#ShowcaseLabel");
    const classLabel = $("#ShowcaseLabelClass") as LabelPanel;
    const abilityLabel = $("#ShowcaseLabelAbility") as LabelPanel;

    function tick(): void {
        const cast = CustomNetTables.GetTableValue("archer_wars_showcase", "cast");
        if (cast && cast.t !== lastT) {
            lastT = cast.t;
            GameUI.SetCameraPositionFromLateralLookAtPosition(cast.x, cast.y);
            classLabel.text = cast.className;
            // Skill casts carry a hotkey ("Q".."R") -> "Ability (W)"; item-
            // showcase rows tag hotkey "ITEM" -> show just the effect name.
            abilityLabel.text = cast.hotkey === "ITEM" ? cast.abilityName : `${cast.abilityName} (${cast.hotkey})`;
            panel.visible = true;
        }
        $.Schedule(TICK, tick);
    }

    tick();
    $.Msg("Archer Wars showcaseLabel loaded");
})();
