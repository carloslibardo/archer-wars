/**
 * Validation recording mode (spec 001, tools-only). Engaged with
 * `+archer_wars_validation 1` on the engine-drive recording launch. It makes a
 * single recorded match PROVE the full catalog works by:
 *   - assigning all 7 classes deterministically (e2eBots),
 *   - granting bots a GOLD stipend so they cross every build-order tier within
 *     the ~15-min recording window (this module),
 *   - arming the coverage ledger (validationLedger).
 *
 * AUTHENTICITY LINE (spec 001 §Global Constraints): only GOLD is granted. Bots
 * still travel to a shop zone, satisfy the real in-zone + gold predicate
 * (lib/shopEligibility.canPurchase), spend the gold, receive the item through
 * the real purchase handler (systems/shopPurchase.onBuyRequest) and use it in
 * real combat. Items are NEVER written directly into inventory (no seeding —
 * the fake-cheat the owner rejected). The stipend only compresses farming time
 * so the full build surfaces on video; the purchase pipeline is genuine.
 *
 * Real matches never see any of this: validationEnabled() is false unless the
 * tools-only convar is set.
 */

/** Gold granted per stipend tick, per bot. */
export const STIPEND_PER_TICK = 400;
/** Seconds between stipend grants. */
export const STIPEND_TICK_SECONDS = 20;
/**
 * Hard cap on total stipend granted per bot. Each bot now walks a rotated
 * ~9-item slice of the full catalog (shopBrain.nextPurchase rotate), and a
 * slice that lands on the artifact block needs 3×1000 for the bows plus cheaper
 * items ahead of them — ~9k tops out a bow-carrier slice. The cap sits above
 * that so any slice is fully reachable, but bounded so a bot can't bank
 * unlimited gold. ~22 ticks × 400 = 8800 over ~7.3 min of alive time, inside a
 * 15-min recording.
 */
export const STIPEND_CAP = 9000;

export function validationEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_validation") ?? 0) > 0;
}

/**
 * Grants a bounded gold stipend to a player. Returns the amount actually
 * granted (0 once the cap is reached), so the caller can stop ticking a
 * fully-funded bot. `alreadyGranted` is the running total this session.
 */
export function grantStipend(playerId: PlayerID, alreadyGranted: number): number {
    if (alreadyGranted >= STIPEND_CAP) return 0;
    const amount = Math.min(STIPEND_PER_TICK, STIPEND_CAP - alreadyGranted);
    PlayerResource.ModifyGold(playerId, amount, true, ModifyGoldReason.UNSPECIFIED);
    return amount;
}
