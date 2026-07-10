// Client-side camera director for the e2e match recording. The server
// (vscripts/systems/matchDirector.ts) publishes the hottest-fight look-at point
// to the `archer_wars_director` net table (singleton key "focus"); this pans
// the RECORDING client's camera there so a bot-vs-bot match is watchable
// instead of sitting on the map-center shop.
//
// Uses GameUI.SetCameraPositionFromLateralLookAtPosition -- the SAME
// client-side call cameraClamp.ts relies on -- because the server-side
// PlayerResource.SetCameraTarget does NOT move the tools host's camera here
// (verified on the VM 2026-07-09: camera stayed on map center for a whole
// match while bots fought all over the field).
//
// Inert in normal play: if the net table has no "focus" row (director convar
// off, so matchDirector never publishes), this never touches the camera, so
// including it in the shared HUD is safe for real matches.
(() => {
    const TICK = 0.3;
    let lastT = -1;

    function tick(): void {
        const focus = CustomNetTables.GetTableValue("archer_wars_director", "focus");
        // Only move on a fresh publish (new server game-time `t`) so we're not
        // re-pinning the camera every 0.5s against a human who might be trying
        // to look elsewhere in a non-recording context; in the recording there
        // is no human input, so this simply follows each new focus point.
        if (focus && focus.t !== lastT) {
            lastT = focus.t;
            GameUI.SetCameraPositionFromLateralLookAtPosition(focus.x, focus.y);
        }
        $.Schedule(TICK, tick);
    }

    tick();
    $.Msg("Archer Wars cameraDirector loaded");
})();
