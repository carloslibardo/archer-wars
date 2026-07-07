// Camera clamp — client-side backstop for "map looks infinite" (2026-07-07
// playtest). The server-side SetCameraBoundsForPlayers global is missing from
// the current typings and may be absent from some engine builds (see
// vscripts/lib/engineExtras.d.ts), so this Panorama loop guarantees the clamp:
// whenever the camera's look-at drifts past the arena bound, snap it back.
// BOUND must match ARENA.cameraBound (vscripts/lib/arenaManifest.ts) — the
// manifest is vscripts-only, so the value is mirrored here as a constant.
(() => {
    const BOUND = 4800; // == ARENA.cameraBound
    const TICK = 0.1;

    function clampTick(): void {
        const look = GameUI.GetCameraLookAtPosition();
        if (look) {
            const x = Math.max(-BOUND, Math.min(BOUND, look[0]));
            const y = Math.max(-BOUND, Math.min(BOUND, look[1]));
            if (x !== look[0] || y !== look[1]) {
                GameUI.SetCameraPositionFromLateralLookAtPosition(x, y);
            }
        }
        $.Schedule(TICK, clampTick);
    }

    clampTick();
    $.Msg("Archer Wars cameraClamp loaded");
})();
