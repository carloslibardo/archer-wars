# Coverage Report — validation recording

Source: `artifacts/match/20260710T214646Z/console.log`, `artifacts/match/20260710T172020Z/console.log`, `artifacts/skills/20260710T173159Z/console.log`
Coverage events parsed: 129

- Item purchases (bought events): 36 total, 19 distinct item ids

### Classes: 7/7

- [x] npc_dota_hero_windrunner
- [x] npc_dota_hero_mirana
- [x] npc_dota_hero_drow_ranger
- [x] npc_dota_hero_clinkz
- [x] npc_dota_hero_hoodwink
- [x] npc_dota_hero_medusa
- [x] npc_dota_hero_sniper

### Abilities: 13/13

- [x] archer_arrow
- [x] archer_spread_shot
- [x] archer_sniper_shot
- [x] archer_hook
- [x] archer_explosive_arrow
- [x] archer_spread_shot_volley
- [x] archer_sniper_shot_deadeye
- [x] archer_locate
- [x] archer_fade
- [x] archer_scout_bird
- [x] archer_detonate
- [x] archer_holy_arrow
- [x] archer_grapple_volley

### Items: 20/20

- [x] item_archer_ward
- [x] item_swap_gem
- [x] item_sacrificial_gem
- [x] item_burst_gem
- [x] item_pull_gem
- [x] item_vision_gem
- [x] item_reinforced_bow
- [x] item_lifesteal_mask
- [x] item_marksmans_luck
- [x] item_dual_arrows
- [x] item_mana_siphon
- [x] item_astral_compass
- [x] item_elven_boots
- [x] item_eagle_eye
- [x] item_welling_boots
- [x] item_enchanted_boots
- [x] item_phoenix_shortbow
- [x] item_jotnar_warbow
- [x] item_raiju_longbow
- [x] item_elemental_bow

## Thresholds (spec 001 SC-001/SC-002)

- SC-001 buys > 0 & ≥5 distinct: PASS (19 distinct)
- SC-002 classes 7/7: PASS (7/7)
- SC-002 abilities ≥12/13: PASS (13/13)
- SC-002 items ≥12/19: PASS (20/20)
