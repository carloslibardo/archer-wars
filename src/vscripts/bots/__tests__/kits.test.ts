import { describe, expect, it } from "vitest";
import { AbilityState, KitContext, adviseKit } from "../kits/kitAdvisor";

const ASSAULT = "npc_dota_hero_windrunner_custom";
const SNIPER = "npc_dota_hero_mirana_custom";
const SHADOW = "npc_dota_hero_drow_ranger_custom";
const DEMO = "npc_dota_hero_clinkz_custom";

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
