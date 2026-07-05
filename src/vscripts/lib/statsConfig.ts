/**
 * Stats backend wiring. SHIPPED INSIDE THE ADDON — Valve hosts custom-game
 * servers, so there is no server-side env to read; the secret here only
 * deters drive-by spam, it is not a trust boundary (the backend's ranked
 * gate + idempotency are). Dev deployment by default; swap both values in
 * the ship commit when a prod deployment exists.
 *
 * Empty STATS_BASE_URL disables all progression HTTP (fail-open to base game).
 */
export const STATS_BASE_URL: string = "https://frugal-anteater-674.convex.site";
export const STATS_SHARED_SECRET: string = "REVOKED_ROTATED_SECRET";
