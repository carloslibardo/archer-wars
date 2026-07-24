/**
 * Stats backend wiring. SHIPPED INSIDE THE ADDON — Valve hosts custom-game
 * servers, so there is no server-side env to read and no way to keep a value
 * here private: anyone who downloads the addon can read `STATS_SHARED_SECRET`
 * out of the compiled Lua. It is public by construction, not a leak.
 *
 * What the key CAN do: submit match/progression writes that the backend will
 * accept as coming from "a copy of this addon" — i.e. forge kill counts and
 * progression deltas for a steam id, at the rate the backend allows.
 *
 * What the key CANNOT do: read another player's data, authenticate as a
 * particular player, or reach anything outside the stats endpoints. It is a
 * spam deterrent, NOT a trust boundary — the real guards are server-side (the
 * backend's ranked gate + idempotency), and they must stay that way.
 *
 * ROTATION COSTS A REPUBLISH. The value ships in the addon, so changing it
 * means rebuild + Workshop republish, and every un-updated client stops being
 * accepted the moment the old key is invalidated server-side. Procedure:
 * docs/PUBLISHING.md § "Rotating the stats key". Do not treat rotation as a
 * cheap incident response — plan it with a release.
 *
 * Dev deployment by default; swap both values in the ship commit when a prod
 * deployment exists.
 *
 * Empty STATS_BASE_URL disables all progression HTTP (fail-open to base game).
 *
 * This value was rotated at public release; the historical value is revoked
 * server-side and no longer accepted.
 */
export const STATS_BASE_URL: string = "https://frugal-anteater-674.convex.site";
export const STATS_SHARED_SECRET: string = "bf75a826598772e6a394f4102cbb3e65";
