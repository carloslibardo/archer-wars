/**
 * Parses the "-gold" dev/playtest chat command. Pure so it is unit-tested
 * without the engine. Returns the gold amount to grant, or undefined when the
 * text is not a "-gold" command.
 *
 *   "-gold"          -> DEFAULT_GOLD (20000)
 *   "-gold 50000"    -> 50000
 *   "  -GOLD 250 "   -> 250   (trimmed + case-insensitive)
 *   "-goldxyz"       -> undefined (must be the exact "-gold" token)
 *   "-gold -5"       -> DEFAULT_GOLD (non-positive amount ignored)
 *   "gg"             -> undefined
 */
export const DEFAULT_GOLD = 20000;

export function parseGoldCommand(text: string): number | undefined {
    const tokens = text.trim().toLowerCase().split(" ");
    const parts = tokens.filter(t => t.length > 0);
    if (parts.length === 0 || parts[0] !== "-gold") return undefined;
    if (parts.length < 2) return DEFAULT_GOLD;
    const amount = Number(parts[1]);
    if (!Number.isFinite(amount) || amount <= 0) return DEFAULT_GOLD;
    return Math.floor(amount);
}
