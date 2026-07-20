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

  it("never triggers when `every` is 0 or negative (missing KV value)", () => {
    // GetSpecialValueFor returns 0 for a missing/typo'd KV key; without the
    // guard `next >= 0` was true on the FIRST hit, so the item proc'd on every
    // single arrow instead of doing nothing.
    const t = new HitCounterTracker();
    expect(t.recordHit(1, 0)).toBe(false);
    expect(t.recordHit(1, 0)).toBe(false);
    expect(t.recordHit(1, -1)).toBe(false);
    expect(t.getCount(1)).toBe(0); // refused hits don't advance the counter either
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
