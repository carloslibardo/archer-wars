import { describe, expect, it } from "vitest";
import { ExplosiveChargeRegistry } from "../explosiveCharges";

describe("ExplosiveChargeRegistry", () => {
  it("plants and counts charges per caster", () => {
    const r = new ExplosiveChargeRegistry();
    r.plant(1, { x: 0, y: 0, z: 0 });
    r.plant(1, { x: 10, y: 0, z: 0 });
    expect(r.count(1)).toBe(2);
    expect(r.count(2)).toBe(0);
  });

  it("drainAll returns all charges and clears them", () => {
    const r = new ExplosiveChargeRegistry();
    r.plant(1, { x: 1, y: 2, z: 3 });
    r.plant(1, { x: 4, y: 5, z: 6 });
    const drained = r.drainAll(1);
    expect(drained).toHaveLength(2);
    expect(r.count(1)).toBe(0);
    expect(r.drainAll(1)).toHaveLength(0);
  });

  it("caps charges per caster, dropping the oldest first", () => {
    const r = new ExplosiveChargeRegistry();
    for (let i = 0; i < 10; i++) r.plant(1, { x: i, y: 0, z: 0 });
    expect(r.count(1)).toBe(8);
    const drained = r.drainAll(1);
    expect(drained[0]).toEqual({ x: 2, y: 0, z: 0 }); // 0 and 1 dropped
  });

  it("peek reads without draining", () => {
    const registry = new ExplosiveChargeRegistry();
    registry.plant(1, { x: 10, y: 20, z: 0 });
    registry.plant(1, { x: 30, y: 40, z: 0 });
    expect(registry.peek(1).length).toBe(2);
    expect(registry.peek(1).length).toBe(2); // still there
    expect(registry.peek(9)).toEqual([]);
  });
});
