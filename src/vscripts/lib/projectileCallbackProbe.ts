/**
 * VM-only probe for the third VM-only unknown: WHICH projectile-hit callback
 * the engine actually dispatches.
 *
 * `CDOTA_Ability_Lua` exposes two hooks — `OnProjectileHit(target, location)`
 * and `OnProjectileHitHandle(target, location, handle)`. This probe was built
 * on the widely-repeated assumption that the engine calls exactly ONE of them.
 *
 * **It calls both.** The 2026-07-21 smoke run settled it: with both declared,
 * every arrow produced a `plain` line and a `handle` line at an identical game
 * time, in that order, with the per-variant totals locked in lockstep across a
 * full match. That made `resolveArrowHit` run twice per hit — double damage and
 * double item procs — for as long as both hooks were declared.
 *
 * The four damaging arrow abilities now declare ONLY `OnProjectileHitHandle`,
 * the hook that carries the projectile id and therefore keys the elemental
 * charge (`lib/arrowElementCharge.ts`). The probe stays wired because it is
 * what proves that hook still fires: a future Dota patch that flipped dispatch
 * to the handle-less hook would take arrow damage to zero, and the missing
 * marker is the fastest way to see that.
 *
 * Gated on the same `archer_wars_vm_diag` convar the slot dump uses. That
 * convar is registered by `systems/vmDiag.ts`; if it is ever unregistered,
 * `Convars.GetInt` reads back nil and the `?? 0` keeps this inert, so the probe
 * can never reach a real match.
 *
 * Reading the output:
 *   `[VMDIAG] projectile-callback variant=handle ability=archer_arrow`
 *     → the Handle hook fired. Per-projectile keying is live. Expected result.
 *   `[VMDIAG] projectile-callback variant=plain ability=archer_arrow`
 *     → someone re-declared `OnProjectileHit` on that ability. Every hit is
 *       now resolving twice. Delete the hook; see the regression test.
 *   No `projectile-callback` line at all, with arrows visibly landing
 *     → neither hook ran; damage is arriving some other way. Investigate.
 *
 * The `plain` variant is kept in the type purely so that re-declaring the hook
 * is DETECTABLE rather than silent.
 */

export type ProjectileCallbackVariant = "handle" | "plain";

/**
 * Pure de-duplicator: a smoke match fires hundreds of arrows and the answer is
 * the same every time, so emit one line per (variant, ability) pair and stay
 * quiet after that. Kept engine-free so `__tests__/projectileCallbackProbe.ts`
 * can cover the dedup contract directly.
 */
export class ProjectileCallbackProbe {
    private seen = new Set<string>();

    /**
     * Returns the line to print the FIRST time a given ability reports a given
     * variant, and undefined on every later call for that same pair.
     */
    record(variant: ProjectileCallbackVariant, abilityName: string): string | undefined {
        const key = `${variant}:${abilityName}`;
        if (this.seen.has(key)) return undefined;
        this.seen.add(key);
        return `[VMDIAG] projectile-callback variant=${variant} ability=${abilityName}`;
    }

    /** Test hook — a fresh match would construct a fresh probe. */
    reset(): void {
        this.seen.clear();
    }
}

const probe = new ProjectileCallbackProbe();

/**
 * Engine-side entry point called from BOTH projectile-hit callbacks of every
 * damaging arrow ability. No-op unless tools mode + `archer_wars_vm_diag`.
 */
export function probeProjectileCallback(variant: ProjectileCallbackVariant, abilityName: string): void {
    if (!IsInToolsMode()) return;
    if ((Convars.GetInt("archer_wars_vm_diag") ?? 0) <= 0) return;
    const line = probe.record(variant, abilityName);
    if (line !== undefined) print(line);
}
