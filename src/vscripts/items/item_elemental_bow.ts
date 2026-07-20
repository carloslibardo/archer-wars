import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";

/**
 * Elemental Bow — the fusion of Phoenix Shortbow + Jötnar's Warbow + Raiju's
 * Longbow (owning all three merges them, see `systems/shopPurchase.ts`).
 * Not directly purchasable (`ItemPurchasable 0` — merge-only, so it stays out
 * of the 19-item shop catalog pinned by `lib/itemCatalog.ts`).
 *
 * Behaviourless by design like the component bows: `lib/elementalVisuals.ts`
 * rolls the proc at cast time and `lib/arrowHitPipeline.ts` applies the rolled
 * element(s) — for the fused bow, a proc fires all three at once. Both read
 * this item's `AbilityValues` (proc_chance plus mirrors of every component
 * effect value).
 */
@registerAbility()
export class item_elemental_bow extends BaseItem {}
