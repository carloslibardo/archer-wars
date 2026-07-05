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
}

interface ShopCatalogEntry {
    displayName: string;
    /** Must stay in sync with `lib/itemCatalog.ts`'s `ShopTab` union. */
    tab: "consumables" | "attributes" | "weapons_armor" | "misc" | "basics" | "artifacts";
    cost: number;
    recipeCost?: number;
    notes: string;
}
