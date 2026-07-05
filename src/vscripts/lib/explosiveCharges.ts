/**
 * Pure registry of "planted" explosive-arrow charge locations, shared between
 * the Demolitionist's `archer_explosive_arrow` (plants a charge on impact) and
 * `archer_detonate` (detonates every charge the caster has planted) — dossier:
 * "Detonate (all previously-fired arrows explode for AoE)".
 *
 * Kept as plain data + pure functions so the "plant then drain all" lifecycle
 * is unit-testable without any engine calls; `abilities/archer_detonate.ts`
 * reads the drained locations to know where to spawn detonation damage/VFX.
 */
export interface ChargeLocation {
    x: number;
    y: number;
    z: number;
}

const MAX_CHARGES_PER_CASTER = 8;

export class ExplosiveChargeRegistry {
    private charges = new Map<number, ChargeLocation[]>();

    /** Plants a new charge for `casterId`, dropping the oldest if over the cap. */
    plant(casterId: number, location: ChargeLocation): void {
        const list = this.charges.get(casterId) ?? [];
        list.push(location);
        while (list.length > MAX_CHARGES_PER_CASTER) list.shift();
        this.charges.set(casterId, list);
    }

    count(casterId: number): number {
        return this.charges.get(casterId)?.length ?? 0;
    }

    /** Reads planted charges without draining — bot kit advisors use this to time Detonate. */
    peek(casterId: number): readonly ChargeLocation[] {
        return this.charges.get(casterId) ?? [];
    }

    /** Removes and returns all planted charges for `casterId`. */
    drainAll(casterId: number): ChargeLocation[] {
        const list = this.charges.get(casterId) ?? [];
        this.charges.set(casterId, []);
        return list;
    }
}
