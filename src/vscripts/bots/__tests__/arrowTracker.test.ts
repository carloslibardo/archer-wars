import { describe, expect, it } from "vitest";
import {
  ArrowThreatRecord,
  MAX_TRACKED_THREATS,
  ThreatRegistry,
  ZoneThreatRecord,
  arrowPositionAt,
  threatExpired,
} from "../arrowTracker";

function arrow(overrides: Partial<ArrowThreatRecord> = {}): ArrowThreatRecord {
  return {
    kind: "arrow",
    abilityName: "archer_arrow",
    casterPlayerId: 1,
    origin: { x: 0, y: 0 },
    dir: { x: 1, y: 0 },
    speed: 1800,
    distance: 1500,
    radius: 70,
    firedAt: 0,
    ...overrides,
  };
}

describe("arrowTracker", () => {
  it("computes in-flight position", () => {
    const p = arrowPositionAt(arrow(), 0.5);
    expect(p.x).toBeCloseTo(900);
    expect(p.y).toBeCloseTo(0);
  });

  it("expires arrows past max travel distance", () => {
    expect(threatExpired(arrow(), 0.5)).toBe(false); // 900 < 1500
    expect(threatExpired(arrow(), 1.0)).toBe(true); // 1800 > 1500
  });

  it("expires zones after impact", () => {
    const zone: ZoneThreatRecord = {
      kind: "zone",
      abilityName: "archer_holy_arrow",
      casterPlayerId: 2,
      center: { x: 100, y: 100 },
      radius: 300,
      impactAt: 2.0,
      firedAt: 0,
    };
    expect(threatExpired(zone, 1.9)).toBe(false);
    expect(threatExpired(zone, 2.1)).toBe(true);
  });

  it("live() prunes expired records", () => {
    const registry = new ThreatRegistry();
    registry.track(arrow({ firedAt: 0 }));
    registry.track(arrow({ firedAt: 5 }));
    const live = registry.live(5.1);
    expect(live.length).toBe(1);
    expect(live[0].firedAt).toBe(5);
  });

  it("caps the registry, dropping oldest", () => {
    const registry = new ThreatRegistry();
    for (let i = 0; i < MAX_TRACKED_THREATS + 10; i++) {
      registry.track(arrow({ firedAt: 1000 + i })); // far future = never expires yet
    }
    const live = registry.live(0);
    expect(live.length).toBe(MAX_TRACKED_THREATS);
    expect(live[0].firedAt).toBe(1010); // first 10 dropped
  });
});
