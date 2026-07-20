import { describe, expect, it } from "vitest";
import {
  BOT_TUNING,
  DIFFICULTY_ORDER,
  DIFFICULTY_TIERS,
  E2E_SMOKE_PROFILE,
  SHOWCASE_FOE_TIERS,
  STAR_FOE_TIERS,
  difficultyFromConvar,
  parseDifficultyCommand,
  showcaseTierForBot,
  starTierForBot,
} from "../difficulty";

describe("difficulty tiers", () => {
  it("defines exactly the four spec tiers in convar order", () => {
    expect(DIFFICULTY_ORDER).toEqual(["easy", "medium", "hard", "unfair"]);
  });

  it("matches the spec table verbatim", () => {
    expect(DIFFICULTY_TIERS.easy.aimErrorSigmaDeg).toBe(12);
    expect(DIFFICULTY_TIERS.medium.aimErrorSigmaDeg).toBe(7);
    expect(DIFFICULTY_TIERS.hard.aimErrorSigmaDeg).toBe(3);
    expect(DIFFICULTY_TIERS.unfair.aimErrorSigmaDeg).toBe(1);
    expect(DIFFICULTY_TIERS.easy.reactionMs).toBe(600);
    expect(DIFFICULTY_TIERS.unfair.reactionMs).toBe(150);
    expect(DIFFICULTY_TIERS.easy.dodgeChance).toBeCloseTo(0.2);
    expect(DIFFICULTY_TIERS.unfair.dodgeChance).toBeCloseTo(0.9);
    expect(DIFFICULTY_TIERS.hard.retreatHpPct).toBeCloseTo(0.35);
    expect(DIFFICULTY_TIERS.unfair.dynamicRetreat).toBe(true);
    expect(DIFFICULTY_TIERS.easy.shoppingTier).toBe("none");
    expect(DIFFICULTY_TIERS.medium.shoppingTier).toBe("basic");
    expect(DIFFICULTY_TIERS.hard.shoppingTier).toBe("full");
    expect(DIFFICULTY_TIERS.unfair.shoppingTier).toBe("fullActives");
  });

  it("gates item actives to unfair only", () => {
    expect(DIFFICULTY_TIERS.easy.useItemActives).toBe(false);
    expect(DIFFICULTY_TIERS.medium.useItemActives).toBe(false);
    expect(DIFFICULTY_TIERS.hard.useItemActives).toBe(false);
    expect(DIFFICULTY_TIERS.unfair.useItemActives).toBe(true);
  });

  it("gets strictly better tier over tier", () => {
    for (let i = 1; i < DIFFICULTY_ORDER.length; i++) {
      const lower = DIFFICULTY_TIERS[DIFFICULTY_ORDER[i - 1]];
      const higher = DIFFICULTY_TIERS[DIFFICULTY_ORDER[i]];
      expect(higher.aimErrorSigmaDeg).toBeLessThan(lower.aimErrorSigmaDeg);
      expect(higher.reactionMs).toBeLessThan(lower.reactionMs);
      expect(higher.dodgeChance).toBeGreaterThan(lower.dodgeChance);
      expect(higher.kitTier).toBeGreaterThan(lower.kitTier);
    }
  });

  it("maps and clamps the convar value", () => {
    expect(difficultyFromConvar(0).name).toBe("easy");
    expect(difficultyFromConvar(1).name).toBe("medium");
    expect(difficultyFromConvar(3).name).toBe("unfair");
    expect(difficultyFromConvar(-5).name).toBe("easy");
    expect(difficultyFromConvar(99).name).toBe("unfair");
  });

  it("parses the chat command", () => {
    expect(parseDifficultyCommand("-difficulty hard")).toBe("hard");
    expect(parseDifficultyCommand("  -DIFFICULTY Unfair  ")).toBe("unfair");
    expect(parseDifficultyCommand("-difficulty banana")).toBeUndefined();
    expect(parseDifficultyCommand("-difficultyhard")).toBeUndefined();
    expect(parseDifficultyCommand("gg")).toBeUndefined();
  });

  it("smoke profile never retreats, never dodges, never shops", () => {
    expect(E2E_SMOKE_PROFILE.retreatHpPct).toBe(0);
    expect(E2E_SMOKE_PROFILE.dodgeChance).toBe(0);
    expect(E2E_SMOKE_PROFILE.shoppingTier).toBe("none");
    expect(E2E_SMOKE_PROFILE.reactionMs).toBe(0);
  });

  it("smoke profile hunts targets through fog deterministically", () => {
    expect(E2E_SMOKE_PROFILE.locateRule).toBe("hunting");
  });
});

describe("showcase mixed difficulty (spec 2026-07-14)", () => {
  it("puts the Shadow bot at unfair regardless of index", () => {
    expect(showcaseTierForBot(true, 0).name).toBe("unfair");
    expect(showcaseTierForBot(true, 5).name).toBe("unfair");
  });

  it("spreads the nine foes 2 easy / 3 medium / 2 hard / 2 unfair by add-order", () => {
    const foes = Array.from({ length: 9 }, (_, i) => showcaseTierForBot(false, i).name);
    expect(foes).toEqual([
      "easy", "easy", "medium", "medium", "medium", "hard", "hard", "unfair", "unfair",
    ]);
  });

  it("declares the foe table verbatim", () => {
    expect(SHOWCASE_FOE_TIERS).toEqual([
      "easy", "easy", "medium", "medium", "medium", "hard", "hard", "unfair", "unfair",
    ]);
  });

  it("wraps the foe distribution past nine", () => {
    expect(showcaseTierForBot(false, 9).name).toBe("easy");
    expect(showcaseTierForBot(false, 11).name).toBe("medium");
  });
});

describe("star-POV difficulty (spec 2026-07-14 v2)", () => {
  it("puts the star at unfair regardless of index", () => {
    expect(starTierForBot(true, 0).name).toBe("unfair");
    expect(starTierForBot(true, 7).name).toBe("unfair");
  });

  it("caps the nine foes — 4 easy / 4 medium / 1 hard, no unfair rivals", () => {
    const foes = Array.from({ length: 9 }, (_, i) => starTierForBot(false, i).name);
    expect(foes).toEqual([
      "easy", "easy", "easy", "easy", "medium", "medium", "medium", "medium", "hard",
    ]);
    expect(foes).not.toContain("unfair");
  });

  it("declares the foe table verbatim", () => {
    expect(STAR_FOE_TIERS).toEqual([
      "easy", "easy", "easy", "easy", "medium", "medium", "medium", "medium", "hard",
    ]);
  });

  it("wraps the foe distribution past nine", () => {
    expect(starTierForBot(false, 9).name).toBe("easy");
    expect(starTierForBot(false, 13).name).toBe("medium");
  });
});

/**
 * BOT_TUNING moved here verbatim from `bots/botAgent.ts` (review follow-up:
 * difficulty.ts claims to hold every bot behavior knob). This locks the values
 * so the relocation stays a relocation — changing any of them is a BALANCE
 * change that needs a playtest, and it should fail here first.
 */
describe("BOT_TUNING (tier-independent knobs relocated from botAgent)", () => {
  it("keeps the exact botAgent values", () => {
    expect(BOT_TUNING).toEqual({
      dodgeLockSeconds: 0.4,
      castHoldSeconds: 0.9,
      huntRange: 2500,
      noContactRoamSeconds: 10,
      orbitStepRadians: 0.45,
      clusterRadius: 350,
    });
  });

  it("is shared by every tier — no per-tier override exists yet (deliberate)", () => {
    for (const tier of DIFFICULTY_ORDER) {
      expect(Object.keys(DIFFICULTY_TIERS[tier])).not.toContain("castHoldSeconds");
      expect(Object.keys(DIFFICULTY_TIERS[tier])).not.toContain("huntRange");
    }
  });
});
