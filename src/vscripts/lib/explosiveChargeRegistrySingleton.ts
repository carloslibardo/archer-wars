import { ExplosiveChargeRegistry } from "./explosiveCharges";

/**
 * Single shared registry instance used by `abilities/archer_explosive_arrow.ts`
 * (plants charges) and `abilities/archer_detonate.ts` (drains + detonates
 * them) — split into its own module so both ability files import the exact
 * same instance without one importing the other.
 */
export const explosiveChargeRegistry = new ExplosiveChargeRegistry();
