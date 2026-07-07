import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";

/**
 * Elemental Bow — the fusion of Phoenix Shortbow + Jötnar's Warbow + Raiju's
 * Longbow (owning all three merges them, see `systems/shopPurchase.ts`).
 * Not directly purchasable (`ItemPurchasable 0` — merge-only, so it stays out
 * of the 19-item shop catalog pinned by `lib/itemCatalog.ts`).
 *
 * Behaviourless by design like the component bows: the per-arrow random
 * element proc (and the all-three proc) is resolved centrally in
 * `lib/arrowHitPipeline.ts` via `lib/elementalBow.ts#rollElementalProcs`,
 * reading this item's `AbilityValues` (proc_chance / all_proc_chance plus
 * mirrors of every component effect value).
 */
@registerAbility()
export class item_elemental_bow extends BaseItem {}
