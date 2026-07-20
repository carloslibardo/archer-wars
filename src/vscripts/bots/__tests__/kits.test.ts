import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  ALL_KIT_ABILITY_NAMES,
  AbilityState,
  DEFAULT_ENGAGE_BAND,
  KitContext,
  adviseKit,
  isSniperBandHero,
  kitAbilityNames,
  preferredEngageBand,
} from "../kits/kitAdvisor";
import { SNIPE_MIN_RANGE } from "../kits/sniper";

const ASSAULT = "npc_dota_hero_windrunner";
const SNIPER = "npc_dota_hero_mirana";
const SHADOW = "npc_dota_hero_drow_ranger";
const DEMO = "npc_dota_hero_clinkz";
// Tier-locked classes (npc_heroes_custom.txt) — these had NO kit entry at all,
// so a bot piloting one never cast its signature ability.
const VOLLEY = "npc_dota_hero_hoodwink";
const MEDUSA = "npc_dota_hero_medusa";
const DEADEYE = "npc_dota_hero_sniper";

function allCastable(...names: string[]): AbilityState[] {
  return names.map(name => ({ name, castable: true }));
}

function ctx(overrides: Partial<KitContext> = {}): KitContext {
  return {
    selfHpPct: 1.0,
    target: { pos: { x: 800, y: 0 }, hpPct: 0.8, distance: 800, stationary: false },
    clusterCount: 1,
    plantedCharges: 0,
    kitTier: 2,
    ...overrides,
  };
}

describe("shared rules", () => {
  it("kitTier 0 never casts anything", () => {
    expect(adviseKit(ASSAULT, ctx({ kitTier: 0 }), allCastable("archer_spread_shot", "archer_holy_arrow"))).toBeUndefined();
  });

  it("holy arrow takes precedence on a low-HP target", () => {
    const plan = adviseKit(ASSAULT, ctx({ target: { pos: { x: 800, y: 0 }, hpPct: 0.3, distance: 800, stationary: false } }), allCastable("archer_spread_shot", "archer_holy_arrow"));
    expect(plan?.abilityName).toBe("archer_holy_arrow");
    expect(plan?.targetPos).toEqual({ x: 800, y: 0 });
  });

  it("holy arrow is skipped when not castable (Shadow has no slot)", () => {
    const plan = adviseKit(SHADOW, ctx({ target: { pos: { x: 800, y: 0 }, hpPct: 0.3, distance: 800, stationary: false } }), [
      { name: "archer_hook", castable: true },
      { name: "archer_holy_arrow", castable: false },
    ]);
    expect(plan?.abilityName).toBe("archer_hook");
  });
});

describe("assault", () => {
  it("spreads at close range", () => {
    expect(adviseKit(ASSAULT, ctx(), allCastable("archer_spread_shot"))?.abilityName).toBe("archer_spread_shot");
  });

  it("spreads into a cluster even at long range", () => {
    const c = ctx({ clusterCount: 2, target: { pos: { x: 1200, y: 0 }, hpPct: 0.8, distance: 1200, stationary: false } });
    expect(adviseKit(ASSAULT, c, allCastable("archer_spread_shot"))?.abilityName).toBe("archer_spread_shot");
  });

  it("holds spread at long range on a lone target", () => {
    const c = ctx({ target: { pos: { x: 1200, y: 0 }, hpPct: 0.8, distance: 1200, stationary: false } });
    expect(adviseKit(ASSAULT, c, allCastable("archer_spread_shot"))).toBeUndefined();
  });
});

describe("sniper", () => {
  it("snipes a stationary target", () => {
    const c = ctx({ target: { pos: { x: 800, y: 0 }, hpPct: 0.8, distance: 800, stationary: true } });
    expect(adviseKit(SNIPER, c, allCastable("archer_sniper_shot"))?.abilityName).toBe("archer_sniper_shot");
  });

  it("snipes at extreme range even if moving", () => {
    const c = ctx({ target: { pos: { x: 1500, y: 0 }, hpPct: 0.8, distance: 1500, stationary: false } });
    expect(adviseKit(SNIPER, c, allCastable("archer_sniper_shot"))?.abilityName).toBe("archer_sniper_shot");
  });

  it("holds on a close moving target", () => {
    expect(adviseKit(SNIPER, ctx(), allCastable("archer_sniper_shot"))).toBeUndefined();
  });

  it("sends the hawk toward the target when no snipe window and kitTier >= 2", () => {
    const plan = adviseKit(SNIPER, ctx({ kitTier: 2 }), allCastable("archer_sniper_shot", "archer_scout_bird"));
    expect(plan?.abilityName).toBe("archer_scout_bird");
    expect(plan?.targetPos).toEqual({ x: 800, y: 0 });
  });

  it("does not send the hawk below kitTier 2", () => {
    const plan = adviseKit(SNIPER, ctx({ kitTier: 1 }), allCastable("archer_sniper_shot", "archer_scout_bird"));
    expect(plan).toBeUndefined();
  });
});

describe("shadow", () => {
  it("hooks inside the band", () => {
    expect(adviseKit(SHADOW, ctx(), allCastable("archer_hook"))?.abilityName).toBe("archer_hook");
  });

  it("holds outside the band", () => {
    const far = ctx({ target: { pos: { x: 1300, y: 0 }, hpPct: 0.8, distance: 1300, stationary: false } });
    expect(adviseKit(SHADOW, far, allCastable("archer_hook"))).toBeUndefined();
  });
});

describe("demolitionist", () => {
  it("seeds explosive arrows by default", () => {
    expect(adviseKit(DEMO, ctx(), allCastable("archer_explosive_arrow", "archer_detonate"))?.abilityName).toBe("archer_explosive_arrow");
  });

  it("detonates a seeded cluster at kitTier >= 2", () => {
    const c = ctx({ plantedCharges: 2 });
    const plan = adviseKit(DEMO, c, allCastable("archer_explosive_arrow", "archer_detonate"));
    expect(plan?.abilityName).toBe("archer_detonate");
    expect(plan?.targetPos).toBeUndefined(); // no-target cast
  });

  it("keeps seeding (no detonate) at kitTier 1", () => {
    const c = ctx({ plantedCharges: 3, kitTier: 1 });
    expect(adviseKit(DEMO, c, allCastable("archer_explosive_arrow", "archer_detonate"))?.abilityName).toBe("archer_explosive_arrow");
  });
});

// ---- tier-locked classes (hoodwink / medusa / sniper) -------------------

describe("volley (tier-locked, base hoodwink)", () => {
  it("casts the volley spread at close range", () => {
    expect(adviseKit(VOLLEY, ctx(), allCastable("archer_spread_shot_volley"))?.abilityName).toBe(
      "archer_spread_shot_volley",
    );
  });

  it("casts the volley spread into a cluster at long range", () => {
    const c = ctx({ clusterCount: 2, target: { pos: { x: 1200, y: 0 }, hpPct: 0.8, distance: 1200, stationary: false } });
    expect(adviseKit(VOLLEY, c, allCastable("archer_spread_shot_volley"))?.abilityName).toBe(
      "archer_spread_shot_volley",
    );
  });

  it("never reaches for the base Assault spread it does not own", () => {
    expect(adviseKit(VOLLEY, ctx(), allCastable("archer_spread_shot"))).toBeUndefined();
  });
});

describe("deadeye (tier-locked, base sniper)", () => {
  it("snipes a stationary target with the deadeye shot", () => {
    const c = ctx({ target: { pos: { x: 800, y: 0 }, hpPct: 0.8, distance: 800, stationary: true } });
    expect(adviseKit(DEADEYE, c, allCastable("archer_sniper_shot_deadeye"))?.abilityName).toBe(
      "archer_sniper_shot_deadeye",
    );
  });

  it("sends the hawk when there is no snipe window (kitTier >= 2)", () => {
    const plan = adviseKit(DEADEYE, ctx(), allCastable("archer_sniper_shot_deadeye", "archer_scout_bird"));
    expect(plan?.abilityName).toBe("archer_scout_bird");
  });

  it("never reaches for the base Sniper shot it does not own", () => {
    const c = ctx({ target: { pos: { x: 1500, y: 0 }, hpPct: 0.8, distance: 1500, stationary: false } });
    expect(adviseKit(DEADEYE, c, allCastable("archer_sniper_shot"))).toBeUndefined();
  });
});

describe("medusa (tier-locked)", () => {
  it("seeds explosive arrows like the Demolitionist", () => {
    expect(adviseKit(MEDUSA, ctx(), allCastable("archer_explosive_arrow"))?.abilityName).toBe(
      "archer_explosive_arrow",
    );
  });

  it("detonates a seeded cluster at kitTier >= 2", () => {
    const c = ctx({ plantedCharges: 2 });
    expect(adviseKit(MEDUSA, c, allCastable("archer_explosive_arrow", "archer_detonate"))?.abilityName).toBe(
      "archer_detonate",
    );
  });
});

describe("grapple volley (shared Shadow/Medusa ult)", () => {
  it("Shadow ults in reach on the full kit, ahead of the single hook", () => {
    const plan = adviseKit(SHADOW, ctx(), allCastable("archer_hook", "archer_grapple_volley"));
    expect(plan?.abilityName).toBe("archer_grapple_volley");
  });

  it("Medusa ults in reach too", () => {
    const plan = adviseKit(MEDUSA, ctx(), allCastable("archer_explosive_arrow", "archer_grapple_volley"));
    expect(plan?.abilityName).toBe("archer_grapple_volley");
  });

  it("holds the ult below kitTier 2", () => {
    const plan = adviseKit(SHADOW, ctx({ kitTier: 1 }), allCastable("archer_hook", "archer_grapple_volley"));
    expect(plan?.abilityName).toBe("archer_hook");
  });

  it("holds the ult out of reach", () => {
    const far = ctx({ target: { pos: { x: 1600, y: 0 }, hpPct: 0.8, distance: 1600, stationary: false } });
    expect(adviseKit(SHADOW, far, allCastable("archer_grapple_volley"))).toBeUndefined();
  });
});

// ---- derived castability list (no hand-maintained literal) --------------

describe("kit ability name derivation", () => {
  it("covers every archer_* ability literal any kit module names", () => {
    // Source scan, so a new kit that names a new ability FAILS here instead of
    // silently reporting that ability as never castable (the bug that hid
    // grapple_volley / spread_shot_volley / sniper_shot_deadeye from bots).
    const kitsDir = join(__dirname, "..", "kits");
    const referenced = new Set<string>();
    for (const file of readdirSync(kitsDir)) {
      if (!file.endsWith(".ts")) continue;
      const source = readFileSync(join(kitsDir, file), "utf8");
      for (const m of source.matchAll(/"(archer_[a-z_]+)"/g)) referenced.add(m[1]);
    }
    expect(referenced.size).toBeGreaterThan(0);
    for (const name of referenced) expect(ALL_KIT_ABILITY_NAMES).toContain(name);
  });

  it("includes the three signature abilities the old hand-written list omitted", () => {
    for (const name of ["archer_grapple_volley", "archer_spread_shot_volley", "archer_sniper_shot_deadeye"]) {
      expect(ALL_KIT_ABILITY_NAMES).toContain(name);
    }
  });

  it("probes only the shared ults + the hero's own kit", () => {
    expect(kitAbilityNames(ASSAULT)).toEqual([
      "archer_holy_arrow",
      "archer_grapple_volley",
      "archer_spread_shot",
    ]);
    expect(kitAbilityNames(DEADEYE)).toContain("archer_sniper_shot_deadeye");
    expect(kitAbilityNames(DEADEYE)).not.toContain("archer_sniper_shot");
  });

  it("falls back to the full union for an unknown hero (class swap in flight)", () => {
    expect(kitAbilityNames("npc_dota_hero_axe")).toEqual(ALL_KIT_ABILITY_NAMES);
  });
});

describe("preferred engage band", () => {
  it("is the snipe range for BOTH snipe classes, including the tier-locked Deadeye", () => {
    expect(preferredEngageBand(SNIPER)).toBe(SNIPE_MIN_RANGE);
    expect(preferredEngageBand(DEADEYE)).toBe(SNIPE_MIN_RANGE);
    expect(isSniperBandHero(DEADEYE)).toBe(true);
  });

  it("is the default band for everyone else", () => {
    expect(preferredEngageBand(ASSAULT)).toBe(DEFAULT_ENGAGE_BAND);
    expect(preferredEngageBand(DEMO)).toBe(DEFAULT_ENGAGE_BAND);
    expect(isSniperBandHero(ASSAULT)).toBe(false);
  });
});
