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

  // prune() replaced the old live(now) side-effect filter: pruning is engine-tick
  // work (Perception.updateTracks) done once for all bots, and live() now just
  // hands back the stable array — readers re-check expiry themselves
  // (dodge.perceivedThreats), so a record expiring between prunes is still safe.
  it("prune() drops expired records", () => {
    const registry = new ThreatRegistry();
    registry.track(arrow({ firedAt: 0 }));
    registry.track(arrow({ firedAt: 5 }));
    registry.prune(5.1);
    const live = registry.live();
    expect(live.length).toBe(1);
    expect(live[0].firedAt).toBe(5);
  });

  it("live() returns a stable reference and does not prune", () => {
    const registry = new ThreatRegistry();
    registry.track(arrow({ firedAt: 0 }));
    expect(registry.live()).toBe(registry.live()); // same array, no per-call copy
    expect(registry.live().length).toBe(1); // still there: only prune() removes
  });

  it("caps the registry, dropping oldest", () => {
    const registry = new ThreatRegistry();
    for (let i = 0; i < MAX_TRACKED_THREATS + 10; i++) {
      registry.track(arrow({ firedAt: 1000 + i })); // far future = never expires yet
    }
    const live = registry.live();
    expect(live.length).toBe(MAX_TRACKED_THREATS);
    expect(live[0].firedAt).toBe(1010); // first 10 dropped
  });
});
