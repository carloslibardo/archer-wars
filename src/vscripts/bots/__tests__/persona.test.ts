import { describe, expect, it } from "vitest";
import { imul32, mulberry32, personaFor } from "../persona";

describe("persona", () => {
  it("imul32 matches Math.imul across a spread of int32 pairs", () => {
    const pairs: Array<[number, number]> = [
      [0, 0],
      [1, 1],
      [2, 3],
      [-1, 1],
      [-7, -13],
      [0x6d2b79f5, 0x6d2b79f5],
      [70000, 70000], // > 2^16
      [-70000, 12345],
      [0xffffffff, 0xffffffff],
      [0x7fffffff, 2],
      [-0x80000000, -1],
    ];
    for (const [a, b] of pairs) {
      expect(imul32(a, b)).toBe(Math.imul(a, b));
    }
  });

  it("mulberry32 is deterministic and in [0,1)", () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    for (let i = 0; i < 100; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it("same playerId gives same persona", () => {
    expect(personaFor(3)).toEqual(personaFor(3));
  });

  it("different playerIds give different personas", () => {
    const a = personaFor(3);
    const b = personaFor(7);
    expect(a.aggression !== b.aggression || a.rangeOffset !== b.rangeOffset || a.thinkJitter !== b.thinkJitter).toBe(true);
  });

  it("fields stay in spec ranges", () => {
    for (let id = 0; id < 24; id++) {
      const p = personaFor(id);
      expect(p.aggression).toBeGreaterThanOrEqual(0.9);
      expect(p.aggression).toBeLessThanOrEqual(1.1);
      expect(p.rangeOffset).toBeGreaterThanOrEqual(-100);
      expect(p.rangeOffset).toBeLessThanOrEqual(100);
      expect(p.thinkJitter).toBeGreaterThanOrEqual(0.85);
      expect(p.thinkJitter).toBeLessThanOrEqual(1.15);
      expect([1, -1]).toContain(p.orbitDir);
    }
  });
});
