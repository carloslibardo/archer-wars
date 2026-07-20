/**
 * Shared custom net table contracts — the server (`src/vscripts/`) writes
 * these, the Panorama UI (`src/panorama/`) reads them. Declared once here
 * (rather than duplicated per-side) so both `tsc` programs type-check
 * against the exact same shape; table *names* must additionally be listed in
 * `game/scripts/custom_net_tables.txt` for the engine to allow them.
 */
interface CustomNetTableDeclarations {
    /** Player id (stringified) -> running kill count. Written by `GameMode.onEntityKilled`. */
    archer_wars_score: Record<string, { kills: number }>;

    /** Player id (stringified) -> whether they're standing in the center shop zone. Written by `systems/shopZone.ts`. */
    archer_wars_shop: Record<string, { insideShopZone: boolean }>;

    /**
     * Static catalog of the 19 shop items, published once at game start from
     * `lib/itemCatalog.ts#SHOP_ITEMS` (single source of truth — this table is
     * a read-only mirror for the Panorama shop panel, never hand-authored).
     * Keyed by internal item name.
     */
    archer_wars_shop_catalog: Record<string, ShopCatalogEntry>;

    /**
     * Player id (stringified) -> locked archer class. Written by
     * `systems/classSelect.ts` on pick. State (not a fire-once event) so the
     * class-select overlay hides correctly even if the Panorama HUD loads
     * after the `archer_wars_class_locked` event was sent (slow client load
     * raced the event in the headless smoke).
     */
    archer_wars_class: Record<string, { heroName: string }>;

    /**
     * Player id (stringified) -> cross-match profile, written by
     * `systems/progression.ts#fetchProfiles` once the backend answers.
     * Absent key = zeroed Wood profile (backend down or bot).
     */
    archer_wars_progress: Record<
        string,
        { steamId: string; tier: string; lifetimeKills: number; wins: number; unlocks: Record<string, 1> }
    >;

    /**
     * Player id (stringified) -> post-match progression delta, written by
     * `systems/progression.ts#reportMatch` at POST_GAME. Consumed by the
     * end screen ("+N kills -> X/Y to <tier>").
     */
    archer_wars_progress_result: Record<
        string,
        { killsDelta: number; lifetimeKills: number; tier: string; tierUp: 0 | 1; nextTierName: string; nextTierAt: number }
    >;

    /**
     * Singleton (key "state") host-chosen bot config, written by
     * `systems/botSelect.ts` on every host change + once at start. Mirror of the
     * bot convars so the pre-game bot-setup panel (`panorama/botSelect.ts`)
     * reflects server-confirmed state even if the HUD loads late. `fill` is
     * stored as 0|1; `count` is -1 for the "fill all empty slots" default;
     * `hostPlayerId` is -1 until a human connects.
     */
    archer_wars_bot_config: Record<
        string,
        { fill: number; count: number; difficulty: number; hostPlayerId: number }
    >;

    /**
     * Singleton (key "focus") roaming-camera look-at point for the e2e match
     * recording, written by `systems/matchDirector.ts` (server picks the
     * hottest fight) and consumed by `panorama/cameraDirector.ts` (client
     * moves the camera — the only camera API that works for the tools host).
     * `t` is server game time, so the client can detect a fresh update.
     */
    archer_wars_director: Record<string, { x: number; y: number; t: number }>;

    /**
     * Singleton (key "cast") skill-showcase caption + camera, written by
     * `systems/skillShowcase.ts` (server, tools-only) and consumed by
     * `panorama/showcaseLabel.ts` (client moves camera to the CASTER point +
     * shows the class/ability/hotkey label). `t` is server game time so the
     * client only acts on a fresh cast. Absent in normal play (mode inert).
     */
    /**
     * Singleton (key "match") match rules the HUD must not hardcode. `killsToWin`
     * is the EFFECTIVE win threshold — `GameMode.ts`'s KILLS_TO_WIN unless the
     * e2e convar `archer_wars_e2e_kills` lowers it — published once at Activate
     * so `panorama/killboard.ts` / `panorama/localHud.ts` stop shipping their own
     * copy of "20" (which lied during e2e runs). Panorama files are loaded as
     * plain scripts and cannot import the constant, so this table is the plumbing.
     */
    archer_wars_rules: Record<string, { killsToWin: number }>;

    archer_wars_showcase: Record<
        string,
        { x: number; y: number; className: string; abilityName: string; hotkey: string; t: number }
    >;
}

interface ShopCatalogEntry {
    displayName: string;
    /** Must stay in sync with `lib/itemCatalog.ts`'s `ShopTab` union. */
    tab: "consumables" | "attributes" | "weapons_armor" | "misc" | "basics" | "artifacts";
    cost: number;
    recipeCost?: number;
    notes: string;
}
