import { describe, expect, it } from "vitest";
import { plannedAbilityLevels, SLOT_MAX_LEVELS, SLOT_PRIORITY } from "../autoLevelPlan";

describe("plannedAbilityLevels", () => {
  it("starts with only Q at hero level 1 (2026-07-08 R10: progressive unlock, not all-from-spawn)", () => {
    // Carlos R10: "start with Q and the others need to be upgraded by each
    // level." Un-reached slots stay level 0 (dark, no hotkey) — intended
    // "not unlocked yet", reversing the R9 level-1 floor.
    expect(plannedAbilityLevels(1)).toEqual([1, 0, 0, 0, 0, 0]);
  });

  it("unlocks one new slot each level: all six kit slots by hero level 6 (ult last)", () => {
    expect(plannedAbilityLevels(2)).toEqual([1, 1, 0, 0, 0, 0]); // +W
    expect(plannedAbilityLevels(3)).toEqual([1, 1, 1, 0, 0, 0]); // +E
    expect(plannedAbilityLevels(4)).toEqual([1, 1, 1, 1, 0, 0]); // +D
    expect(plannedAbilityLevels(5)).toEqual([1, 1, 1, 1, 1, 0]); // +F, ult still locked
    expect(plannedAbilityLevels(6)).toEqual([1, 1, 1, 1, 1, 1]); // +R (ult) at 6
  });

  it("maxes Q and W by the full build (hero level 12/13), strengthening after unlock", () => {
    expect(plannedAbilityLevels(12)[0]).toBe(4); // Q max at 12
    expect(plannedAbilityLevels(13)[1]).toBe(4); // W max at 13
  });

  it("reaches a full build at hero level 13 and never exceeds slot maxes", () => {
    const full = plannedAbilityLevels(13);
    expect(full).toEqual([...SLOT_MAX_LEVELS]);
  });

  it("clamps above the plan length (no over-leveling past a full build)", () => {
    expect(plannedAbilityLevels(30)).toEqual([...SLOT_MAX_LEVELS]);
  });

  it("is monotonic — no slot ever decreases as hero level rises", () => {
    for (let lvl = 1; lvl < 20; lvl++) {
      const a = plannedAbilityLevels(lvl);
      const b = plannedAbilityLevels(lvl + 1);
      for (let s = 0; s < 6; s++) expect(b[s]).toBeGreaterThanOrEqual(a[s]);
    }
  });

  it("priority sequence sums to the total of all slot maxes", () => {
    const totalMax = SLOT_MAX_LEVELS.reduce((a, b) => a + b, 0);
    expect(SLOT_PRIORITY.length).toBe(totalMax);
  });
});

describe("plannedAbilityLevels boundaries", () => {
  it("levels nothing at hero level 0", () => {
    expect(plannedAbilityLevels(0)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it("clamps far past the end of the priority list to the full build", () => {
    expect(plannedAbilityLevels(99)).toEqual(plannedAbilityLevels(SLOT_PRIORITY.length));
    expect(plannedAbilityLevels(99)).toEqual([...SLOT_MAX_LEVELS]);
  });

  it("treats a negative hero level as 0 rather than throwing", () => {
    expect(plannedAbilityLevels(-3)).toEqual([0, 0, 0, 0, 0, 0]);
  });
});
