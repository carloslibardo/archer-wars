/**
 * Single source of truth for the engine's player-slot scan width, plus the
 * "who is the host" seat scan every host-gated system needs.
 *
 * 24 is the engine's player-slot array size — NOT the 10 FFA slots this mode
 * uses. Scanning only 10 (systems/comeback.ts did) silently skips any player
 * the engine seated at a higher id, which is why the constant is centralised
 * here instead of being re-declared per system.
 */
export const MAX_PLAYER_SLOTS = 24;

/**
 * First connected human seat = the host (design spec §Difficulty model), used
 * by systems/difficultyChat.ts and systems/botSelect.ts. Pure: callers inject
 * the two PlayerResource predicates so the scan is unit-testable without the
 * engine.
 */
export function firstHumanSeat(
    isValidPlayer: (id: number) => boolean,
    isFakeClient: (id: number) => boolean,
    maxSlots: number = MAX_PLAYER_SLOTS,
): number | undefined {
    for (let id = 0; id < maxSlots; id++) {
        if (!isValidPlayer(id)) continue;
        if (isFakeClient(id)) continue;
        return id;
    }
    return undefined;
}
