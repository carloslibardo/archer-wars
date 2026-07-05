import { describe, expect, it } from "vitest";
import { add, cross, dist, dot, len, normalize, perp, rotate, scale, sub, vec } from "../vec";

describe("vec", () => {
  it("adds, subtracts, scales", () => {
    expect(add(vec(1, 2), vec(3, 4))).toEqual({ x: 4, y: 6 });
    expect(sub(vec(3, 4), vec(1, 2))).toEqual({ x: 2, y: 2 });
    expect(scale(vec(1, -2), 3)).toEqual({ x: 3, y: -6 });
  });

  it("computes length and distance", () => {
    expect(len(vec(3, 4))).toBe(5);
    expect(dist(vec(1, 1), vec(4, 5))).toBe(5);
  });

  it("dot and cross products", () => {
    expect(dot(vec(1, 2), vec(3, 4))).toBe(11);
    expect(cross(vec(1, 0), vec(0, 1))).toBe(1);
    expect(cross(vec(0, 1), vec(1, 0))).toBe(-1);
  });

  it("normalizes, zero vector falls back to +x", () => {
    expect(normalize(vec(0, 5))).toEqual({ x: 0, y: 1 });
    expect(normalize(vec(0, 0))).toEqual({ x: 1, y: 0 });
  });

  it("perpendicular by side", () => {
    expect(perp(vec(1, 0), 1)).toEqual({ x: -0, y: 1 });
    expect(perp(vec(1, 0), -1)).toEqual({ x: 0, y: -1 });
  });

  it("rotates", () => {
    const r = rotate(vec(1, 0), Math.PI / 2);
    expect(r.x).toBeCloseTo(0, 10);
    expect(r.y).toBeCloseTo(1, 10);
  });
});
