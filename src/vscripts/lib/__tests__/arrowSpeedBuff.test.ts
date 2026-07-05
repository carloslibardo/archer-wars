import { describe, expect, it } from "vitest";
import { ArrowSpeedBuffStore } from "../arrowSpeedBuff";

describe("ArrowSpeedBuffStore", () => {
  it("returns 1 (no bonus) when nothing is pending", () => {
    const s = new ArrowSpeedBuffStore();
    expect(s.consume(1)).toBe(1);
  });

  it("grants a one-shot multiplier that is consumed exactly once", () => {
    const s = new ArrowSpeedBuffStore();
    s.grant(1, 1.4);
    expect(s.peek(1)).toBe(1.4);
    expect(s.consume(1)).toBe(1.4); // next arrow is faster
    expect(s.consume(1)).toBe(1);   // and only that one arrow
  });

  it("keeps the larger multiplier when procced twice before firing", () => {
    const s = new ArrowSpeedBuffStore();
    s.grant(1, 1.3);
    s.grant(1, 1.6);
    s.grant(1, 1.2);
    expect(s.consume(1)).toBe(1.6);
  });

  it("tracks each caster id independently", () => {
    const s = new ArrowSpeedBuffStore();
    s.grant(1, 1.4);
    expect(s.consume(2)).toBe(1); // unrelated caster unaffected
    expect(s.consume(1)).toBe(1.4);
  });
});
