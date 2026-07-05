import { describe, expect, it } from "vitest";
import { applyAimError, gaussian, interceptPoint } from "../aim";
import { dist, vec } from "../vec";

describe("interceptPoint", () => {
  it("aims straight at a stationary target", () => {
    const p = interceptPoint(vec(0, 0), vec(1000, 0), vec(0, 0), 1800);
    expect(p.x).toBeCloseTo(1000);
    expect(p.y).toBeCloseTo(0);
  });

  it("leads a crossing target so arrival times match", () => {
    const shooter = vec(0, 0);
    const p = interceptPoint(shooter, vec(1000, 0), vec(0, 300), 1800);
    expect(p.y).toBeGreaterThan(0);
    // Projectile flight time to intercept == target travel time to intercept.
    const projectileTime = dist(shooter, p) / 1800;
    const targetTime = p.y / 300;
    expect(projectileTime).toBeCloseTo(targetTime, 3);
  });

  it("falls back to current position when no intercept exists", () => {
    // Target outruns the projectile directly away.
    const p = interceptPoint(vec(0, 0), vec(1000, 0), vec(2000, 0), 1800);
    expect(p).toEqual({ x: 1000, y: 0 });
  });
});

describe("gaussian", () => {
  it("returns ~0 for median inputs", () => {
    const rng = seq([0.5, 0.25]);
    expect(Math.abs(gaussian(rng))).toBeLessThan(1e-10);
  });

  it("is deterministic given the same rng", () => {
    expect(gaussian(seq([0.1, 0.7]))).toBe(gaussian(seq([0.1, 0.7])));
  });
});

describe("applyAimError", () => {
  it("sigma 0 leaves the aim unchanged", () => {
    const p = applyAimError(vec(0, 0), vec(1000, 0), 0, seq([0.1, 0.7]));
    expect(p.x).toBeCloseTo(1000);
    expect(p.y).toBeCloseTo(0);
  });

  it("rotates around the shooter, preserving range", () => {
    const shooter = vec(100, 100);
    const aim = vec(1100, 100);
    const p = applyAimError(shooter, aim, 10, seq([0.1, 0]));
    expect(dist(shooter, p)).toBeCloseTo(dist(shooter, aim), 6);
    expect(p.y).not.toBeCloseTo(100, 1); // actually rotated
  });
});

function seq(values: number[]): () => number {
  let i = 0;
  return () => values[i++ % values.length];
}
