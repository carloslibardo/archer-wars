/**
 * First `requested` entries of `all` that are not present in `used`, in `all`
 * order. Any negative `requested` means "every free entry" — matching the
 * arena-fill convention where bot count -1 = fill all empty slots
 * (systems/e2eBots.ts uses this to pick empty FFA teams for fill bots).
 *
 * Pure and engine-free on purpose: the FFA team list carries the ambient
 * DotaTeam enum, which vitest cannot evaluate, so callers pass their pool in
 * and this module stays unit-testable.
 */
export function pickAvailable<T>(all: readonly T[], used: readonly T[], requested: number): T[] {
    const free = all.filter((entry) => !used.includes(entry));
    if (requested < 0) return free;
    const cap = Math.min(Math.floor(requested), free.length);
    return free.slice(0, cap < 0 ? 0 : cap);
}
