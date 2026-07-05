/**
 * This file contains types for the events you want to send between the UI (Panorama)
 * and the server (VScripts).
 * 
 * IMPORTANT: 
 * 
 * The dota engine will change the type of event data slightly when it is sent, so on the
 * Panorama side your event handlers will have to handle NetworkedData<EventType>, changes are:
 *   - Booleans are turned to 0 | 1
 *   - Arrays are automatically translated to objects when sending them as event. You have
 *     to change them back into arrays yourself! See 'toArray()' in src/panorama/hud.ts
 */

// To declare an event for use, add it to this table with the type of its data
interface CustomGameEventDeclarations {
    example_event: ExampleEventData,
    ui_panel_closed: UIPanelClosedEventData,
    // Server -> the one affected player, fired by `systems/heroPick.ts` when a
    // disallowed hero pick got force-swapped to an archer. Consumed by
    // `panorama/heroPickHint.ts` to show a toast (see design spec Phase 8 /
    // PLAN2-BUILD-TODO.md's "hero-pick restriction is enforcement-only" gap).
    archer_wars_hero_pick_denied: ArcherWarsHeroPickDeniedEventData,
    // Client (panorama/shopPanel.ts) -> server, when the local player clicks a
    // "Buy" button on the custom shop panel. `PlayerID` is auto-merged in by
    // the engine (see CCustomGameEventManager.RegisterListener), so it isn't
    // part of this data shape.
    archer_wars_shop_buy_request: ArcherWarsShopBuyRequestEventData,
    // Client (panorama/classSelect.ts) -> server, when the local player clicks
    // an archer card on the class-select overlay (War3-legacy pick flow:
    // players spawn as a default archer and choose their class in-game — the
    // Dota hero-selection grid is skipped entirely via SetCustomGameForceHero).
    // Handled by `systems/classSelect.ts`.
    archer_wars_class_select: ArcherWarsClassSelectEventData,
    // Server -> the picking player, confirming the class choice was accepted
    // and locked in. Hides the class-select overlay.
    archer_wars_class_locked: ArcherWarsClassLockedEventData,
    // Client (panorama/botSelect.ts, HOST only) -> server, when the host
    // toggles "fill empty slots with bots" on the pre-game bot-setup panel.
    // `PlayerID` is auto-merged by the engine; the server (systems/botSelect.ts)
    // re-derives the host (first connected human) and drops the event otherwise.
    archer_wars_bot_set_fill: ArcherWarsBotSetFillEventData,
    // Client (panorama/botSelect.ts, HOST only) -> server, when the host
    // changes the desired bot count (0-9) on the bot-setup panel.
    archer_wars_bot_set_count: ArcherWarsBotSetCountEventData,
    // Client (panorama/botSelect.ts, HOST only) -> server, when the host picks
    // a bot difficulty (0 easy .. 3 unfair) on the bot-setup panel.
    archer_wars_bot_set_difficulty: ArcherWarsBotSetDifficultyEventData,
}

// Define the type of data sent by the example_event event
interface ExampleEventData {
    myNumber: number;
    myBoolean: boolean;
    myString: string;
    myArrayOfNumbers: number[]
}

// This event has no data
interface UIPanelClosedEventData {}

interface ArcherWarsHeroPickDeniedEventData {
    /** Internal unit name of the hero that was disallowed, e.g. "npc_dota_hero_axe". */
    disallowedHero: string;
    /** Internal unit name of the archer the player was switched to. */
    fallbackHero: string;
}

interface ArcherWarsShopBuyRequestEventData {
    /** Internal item name, must be a key of `lib/itemCatalog.ts#SHOP_ITEMS`. */
    itemName: string;
}

interface ArcherWarsClassSelectEventData {
    /** Internal unit name, must be one of `systems/heroPick.ts#ALLOWED_ARCHER_HEROES`. */
    heroName: string;
}

interface ArcherWarsClassLockedEventData {
    /** Internal unit name of the archer the player is now locked to. */
    heroName: string;
}

interface ArcherWarsBotSetFillEventData {
    /** Whether empty FFA slots should be filled with bots. Arrives as 0 | 1 on the Panorama side. */
    enabled: boolean;
}

interface ArcherWarsBotSetCountEventData {
    /** Host-chosen number of bots (0-9), clamped server-side to the empty FFA slots available. */
    count: number;
}

interface ArcherWarsBotSetDifficultyEventData {
    /** Bot difficulty index: 0 easy, 1 medium, 2 hard, 3 unfair (maps through bots/difficulty.ts DIFFICULTY_ORDER). */
    difficulty: number;
}