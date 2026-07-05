import { BaseItem, registerAbility } from "../lib/dota_ts_adapter";

/**
 * Astral Compass — Starfall, every 3rd hit calls down a star.
 *
 * Behaviourless by design: this is a passive proc item whose entire effect is
 * resolved centrally in `lib/arrowHitPipeline.ts` (which reads this item's
 * `AbilityValues` off the caster's inventory on every arrow hit). It exists as
 * an `item_lua` class only so the engine has a concrete, guaranteed-valid item
 * to instantiate — see PLAN2-BUILD-TODO.md §4 (the former `item_datadriven`
 * zero-script approach was unverified in a live VM; `item_lua` + this trivial
 * class removes that risk with zero behaviour change).
 */
@registerAbility()
export class item_astral_compass extends BaseItem {}
