import { describe, expect, it } from "vitest";
import { ArrowThreatRecord, ZoneThreatRecord } from "../arrowTracker";
import { assessThreat, mostUrgent, perceivedThreats } from "../dodge";
import { dist, vec } from "../vec";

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

const zone: ZoneThreatRecord = {
  kind: "zone",
  abilityName: "archer_holy_arrow",
  casterPlayerId: 1,
  center: { x: 0, y: 0 },
  radius: 300,
  impactAt: 1.0,
  firedAt: 0,
};

describe("assessThreat — arrows", () => {
  it("flags a head-on arrow and escapes perpendicular", () => {
    const self = vec(500, 30);
    const a = assessThreat(arrow(), self, 0.1);
    expect(a).toBeDefined();
    expect(a!.timeToImpact).toBeCloseTo(320 / 1800, 3);
    expect(a!.escape.y).toBeGreaterThan(self.y); // dodges away from the path
    expect(a!.escape.x).toBeCloseTo(self.x);
  });

  it("ignores an arrow passing wide", () => {
    expect(assessThreat(arrow(), vec(500, 200), 0.1)).toBeUndefined();
  });

  it("ignores an arrow already past", () => {
    expect(assessThreat(arrow(), vec(100, 0), 0.1)).toBeUndefined();
  });

  it("ignores an arrow that lands short", () => {
    expect(assessThreat(arrow({ distance: 200 }), vec(1000, 0), 0.05)).toBeUndefined();
  });
});

describe("assessThreat — zones", () => {
  it("escapes a zone it is standing in", () => {
    const a = assessThreat(zone, vec(100, 0), 0.5);
    expect(a).toBeDefined();
    expect(a!.timeToImpact).toBeCloseTo(0.5);
    expect(dist(a!.escape, zone.center)).toBeGreaterThan(zone.radius);
  });

  it("ignores a zone it is outside of", () => {
    expect(assessThreat(zone, vec(500, 0), 0.5)).toBeUndefined();
  });
});

describe("perceivedThreats", () => {
  it("filters own arrows and applies reaction delay", () => {
    const threats = [
      arrow({ casterPlayerId: 5 }), // own arrow
      arrow({ casterPlayerId: 1, firedAt: 0.0 }), // old enough to perceive
      arrow({ casterPlayerId: 2, firedAt: 0.4 }), // too fresh at now=0.5, reaction 400ms
    ];
    const seen = perceivedThreats(threats, 5, 0.5, 400);
    expect(seen.length).toBe(1);
    expect(seen[0].casterPlayerId).toBe(1);
  });
});

describe("mostUrgent", () => {
  it("returns the smallest time-to-impact", () => {
    const near = assessThreat(arrow(), vec(300, 0), 0.1)!;
    const far = assessThreat(arrow(), vec(1200, 0), 0.1)!;
    expect(mostUrgent([far, near])).toBe(near);
    expect(mostUrgent([])).toBeUndefined();
  });
});
