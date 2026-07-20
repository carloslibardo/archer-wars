/**
 * Boolean-ish values that arrive from the wire (Panorama CustomGameEvents
 * declare flags as `boolean | 0 | 1`, and NetworkedData turns a wire boolean
 * into 0|1 server-side) must never be tested for truthiness in this codebase:
 * these modules compile to Lua via TSTL, where `0` is TRUTHY. A plain
 * `value ? 1 : 0` therefore writes 1 for an explicit "off" (0) — the bot
 * panel's "Fill: Off" silently enabled fill.
 *
 * Pure + engine-free so the 0 case is directly unit-testable.
 */
export function normalizeFlag(value: boolean | 0 | 1 | undefined): 0 | 1 {
    if (value === undefined) return 0;
    if (value === false) return 0;
    if (value === 0) return 0;
    return 1;
}
