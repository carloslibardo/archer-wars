import { describe, expect, it } from "vitest";
import {
  DIFFICULTY_ORDER,
  DIFFICULTY_TIERS,
  E2E_SMOKE_PROFILE,
  difficultyFromConvar,
  parseDifficultyCommand,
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
