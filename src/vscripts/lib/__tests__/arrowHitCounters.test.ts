import { describe, expect, it } from "vitest";
import { HitCounterTracker } from "../arrowHitCounters";

describe("HitCounterTracker", () => {
  it("triggers exactly every Nth hit and resets", () => {
    const t = new HitCounterTracker();
    expect(t.recordHit(1, 4)).toBe(false); // 1
    expect(t.recordHit(1, 4)).toBe(false); // 2
    expect(t.recordHit(1, 4)).toBe(false); // 3
    expect(t.recordHit(1, 4)).toBe(true);  // 4 -> trigger + reset
    expect(t.getCount(1)).toBe(0);
    expect(t.recordHit(1, 4)).toBe(false); // 1 again
  });

  it("tracks each caster id independently", () => {
    const t = new HitCounterTracker();
    t.recordHit(1, 3);
    t.recordHit(1, 3);
    expect(t.recordHit(2, 3)).toBe(false);
    expect(t.getCount(1)).toBe(2);
    expect(t.getCount(2)).toBe(1);
  });

  it("reset clears the counter for that id only", () => {
    const t = new HitCounterTracker();
    t.recordHit(1, 5);
    t.recordHit(2, 5);
    t.reset(1);
    expect(t.getCount(1)).toBe(0);
    expect(t.getCount(2)).toBe(1);
  });
});
