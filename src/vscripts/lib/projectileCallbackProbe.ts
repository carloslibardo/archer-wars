/**
 * VM-only probe for the third VM-only unknown: WHICH projectile-hit callback
 * the engine actually dispatches.
 *
 * `CDOTA_Ability_Lua` exposes two hooks — `OnProjectileHit(target, location)`
 * and `OnProjectileHitHandle(target, location, handle)` — and the engine calls
 * exactly ONE of them per projectile. Only the Handle variant identifies the
 * projectile, which is what keys the per-projectile elemental charge
 * (`lib/arrowElementCharge.ts`). Both are implemented on all four damaging
 * arrow abilities so damage lands either way, but on the handle-less path the
 * elemental keying silently degrades to the old ability-entindex behavior: an
 * arrow still in flight when the same ability is recast gets repainted.
 *
 * Nothing on the dev Mac can settle which one fires — it is an engine dispatch
 * fact, like the ability-slot dump in `systems/vmDiag.ts`. So mark both paths
 * and read the answer off a smoke run.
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
 *     → the handle-less hook fired. Damage is fine, but the per-projectile fix
 *       is inert and overlapping casts still repaint in-flight arrows.
 *   No `projectile-callback` line at all, with arrows visibly landing
 *     → neither hook ran; damage is arriving some other way. Investigate.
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
