/**
 * Pure per-caster hit-counter used by "every Nth arrow hit" passive items:
 * Dual Arrows ("Double Shot", every 4th arrow) and Astral Compass
 * ("Starfall", every 3rd hit). Kept engine-independent so the modulus/reset
 * behavior is directly unit-testable; `lib/arrowHitPipeline.ts` is the
 * engine-facing caller.
 */
export class HitCounterTracker {
    private counts = new Map<number, number>();

    /** Records a hit for `id`; returns true and resets the counter when it reaches `every`. */
    recordHit(id: number, every: number): boolean {
        const next = (this.counts.get(id) ?? 0) + 1;
        if (next >= every) {
            this.counts.set(id, 0);
            return true;
        }
        this.counts.set(id, next);
        return false;
    }

    getCount(id: number): number {
        return this.counts.get(id) ?? 0;
    }

    reset(id: number): void {
        this.counts.set(id, 0);
    }
}
