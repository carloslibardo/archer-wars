/**
 * Per-caster "next arrow travels faster" one-shot buff — the second half of
 * Raiju's Longbow's lightning proc ("+ speed arrow", dossier §Items). The WC3
 * Lightning Bow / Dota Raiju proc has two effects: shred the target's armor
 * (handled by `modifier_lightning_arrow`) AND speed up the caster's *next*
 * fired arrow. That second half needs state that outlives the hit and is read
 * by the next arrow-firing ability's `OnSpellStart`, so it lives here:
 *
 *   hit → `lib/arrowHitPipeline.ts` calls `grant(entindex, mult)`
 *   next cast → the arrow ability calls `consume(entindex)` and scales its
 *               projectile speed by the returned multiplier.
 *
 * Kept pure/engine-free (keyed by a plain entity-index number) so the
 * grant→consume→clear lifecycle is directly unit-testable, matching the
 * `HitCounterTracker` pattern already used for Dual Arrows / Astral Compass.
 */
export class ArrowSpeedBuffStore {
    private pending = new Map<number, number>();

    /**
     * Grants a one-shot projectile-speed multiplier for a caster's next arrow.
     * If one is already pending (procced twice before the next shot), the
     * larger multiplier wins rather than stacking — a single arrow can only be
     * "the faster arrow" once.
     */
    grant(id: number, multiplier: number): void {
        const existing = this.pending.get(id) ?? 1;
        this.pending.set(id, multiplier > existing ? multiplier : existing);
    }

    /**
     * Sets the caster's next-arrow multiplier to an EXACT value, replacing any
     * pending buff — unlike `grant`, values below 1 stick. Demo/tools use only
     * (spec 004: the showcase slows its demo arrows to ~0.35x so the projectile
     * skin survives ≥5 recording frames; at base speed 1800 the 390u duel hop
     * lasts ~3 frames and thin particles never resolve on camera). Gameplay
     * code paths must keep using `grant`.
     */
    override(id: number, multiplier: number): void {
        this.pending.set(id, multiplier);
    }

    /** Consumes and clears the caster's pending multiplier; returns 1 when none is pending. */
    consume(id: number): number {
        const multiplier = this.pending.get(id) ?? 1;
        this.pending.delete(id);
        return multiplier;
    }

    /** Non-consuming read, for tests/inspection. */
    peek(id: number): number {
        return this.pending.get(id) ?? 1;
    }
}

/** Process-wide singleton shared by the arrow abilities and the hit pipeline. */
export const arrowSpeedBuff = new ArrowSpeedBuffStore();
