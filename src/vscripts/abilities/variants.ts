/**
 * Tier-class ability variants (design spec §3): KV-retuned versions of
 * existing abilities. Dota resolves `ability_lua` by looking up a Lua class
 * with the ability's own name inside its ScriptFile, so each variant is a
 * subclass re-registered under the variant name — the behavior code is
 * inherited unchanged; only AbilityValues (KV) differ.
 */
import { registerAbility } from "../lib/dota_ts_adapter";
import { archer_spread_shot } from "./archer_spread_shot";
import { archer_sniper_shot } from "./archer_sniper_shot";

@registerAbility()
export class archer_spread_shot_volley extends archer_spread_shot {}

@registerAbility()
export class archer_sniper_shot_deadeye extends archer_sniper_shot {}
