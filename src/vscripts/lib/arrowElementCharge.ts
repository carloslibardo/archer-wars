import type { Element } from "./elementalBow";

/**
 * Per-ability record of the elements a cast's arrows should apply on hit.
 *
 * R11 moved the elemental proc from hit-time to a single cast-time roll
 * (lib/elementalVisuals.ts#rollArrowVisual). The arrow ability's OnSpellStart
 * stashes the rolled elements keyed by the ability's entindex; every projectile
 * that cast fires (e.g. Spread Shot's 3 cone arrows) reads the SAME stash on
 * hit via lib/arrowHitPipeline.ts, so the arrow's look and its effect can never
 * disagree. Kept pure (keyed by a plain number) so it is unit-testable.
 *
 * Read is non-consuming: a multi-projectile cast hits several times off one
 * roll. A later cast of the same ability overwrites the entry (accepted edge:
 * an in-flight arrow from the prior cast then uses the newer roll — rare under
 * real cooldowns, not worth per-projectile bookkeeping).
 */
export class ArrowElementChargeStore {
    private byAbility = new Map<number, Element[]>();

    set(abilityId: number, elements: Element[]): void {
        this.byAbility.set(abilityId, elements);
    }

    get(abilityId: number): Element[] {
        return this.byAbility.get(abilityId) ?? [];
    }

    clear(abilityId: number): void {
        this.byAbility.delete(abilityId);
    }
}

/** Process-wide singleton shared by the arrow abilities and the hit pipeline. */
export const arrowElementCharge = new ArrowElementChargeStore();
