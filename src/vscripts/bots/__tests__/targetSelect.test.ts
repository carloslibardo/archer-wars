import { describe, expect, it } from "vitest";
import { selectTarget } from "../targetSelect";
import { vec } from "../vec";

const self = vec(0, 0);

describe("selectTarget", () => {
  it("returns undefined with no candidates", () => {
    expect(selectTarget(self, [])).toBeUndefined();
  });

  it("prefers the closer of two equal-HP targets", () => {
    const id = selectTarget(self, [
      { playerId: 1, pos: vec(500, 0), hpPct: 1.0 },
      { playerId: 2, pos: vec(1500, 0), hpPct: 1.0 },
    ]);
    expect(id).toBe(1);
  });

  it("prefers the lower-HP of two equidistant targets", () => {
    const id = selectTarget(self, [
      { playerId: 1, pos: vec(800, 0), hpPct: 0.9 },
      { playerId: 2, pos: vec(0, 800), hpPct: 0.3 },
    ]);
    expect(id).toBe(2);
  });

  it("chases a finishable target over a closer healthy one", () => {
    const id = selectTarget(self, [
      { playerId: 1, pos: vec(400, 0), hpPct: 1.0 },
      { playerId: 2, pos: vec(900, 0), hpPct: 0.2 },
    ]);
    expect(id).toBe(2);
  });

  it("sticks with the current target despite a slightly better option", () => {
    const candidates = [
      { playerId: 1, pos: vec(600, 0), hpPct: 1.0 },
      { playerId: 2, pos: vec(900, 0), hpPct: 1.0 },
    ];
    expect(selectTarget(self, candidates, 2)).toBe(2); // sticky
    expect(selectTarget(self, candidates)).toBe(1); // no stickiness → closest
  });
});
