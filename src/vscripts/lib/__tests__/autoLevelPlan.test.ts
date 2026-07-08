import { describe, expect, it } from "vitest";
import { plannedAbilityLevels, SLOT_MAX_LEVELS, SLOT_PRIORITY } from "../autoLevelPlan";

describe("plannedAbilityLevels", () => {
  it("makes every non-ult skill usable from hero level 1 (2026-07-08 playtest: dark icons, no hotkeys)", () => {
    // W3 Archer Wars baseline: Q/W/E/D/F all castable from first spawn —
    // only the ult waits. A level-0 ability renders dark with no hotkey
    // label, which read as "hotkeys not appearing" in the playtest.
    expect(plannedAbilityLevels(1)).toEqual([1, 1, 1, 1, 1, 0]);
  });

  it("unlocks the ult (slot 5) at hero level 6, not before", () => {
    expect(plannedAbilityLevels(5)[5]).toBe(0);
    expect(plannedAbilityLevels(6)[5]).toBe(1);
  });

  it("maxes Q and W by hero level 9", () => {
    const lvl9 = plannedAbilityLevels(9);
    expect(lvl9[0]).toBe(4); // Q max
    expect(lvl9[1]).toBe(4); // W max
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
