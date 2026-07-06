/**
 * Single source of truth for the concentric Archer Wars arena.
 * Pure data + pure geometry — NO game API, unit-tested on Mac.
 * Consumed by (a) the runtime terrain gameplay and (b) mapgen (via arena.json).
 * All radii/heights in Dota units from center. Numbers are DESIGN-FRESH knobs.
 */
export const ARENA = {
  center: [0, 0] as const,
  spawnRadius: 3000,
  rim: { inner: 3200, outer: 3600, z: 600, blocking: true },
  field: { z: 128 },
  moat: { inner: 1900, outer: 2500, bedZ: -80, shallowBand: 250 }, // 600 wide; outer 250 shallow, inner 350 deep
  // The center is a FLAT court enclosed by a raised wall ring, not a raised
  // plateau: Dota tile-grid GridNav rejects EVERY height-level transition
  // that lacks edit-time ramp tile pieces (proven in-engine 2026-07-06 —
  // graded 0→1→2 vertices and edgesPath marks under both index orderings all
  // returned FindPathLength -1, while flat bridge/field probes pathed fine).
  // So every walkable route stays on one level; the wall (level 2, cliffBand
  // wide ≥ 1.5 grid cells so vertex quantization can't leave nav holes)
  // blocks like a cliff, and the 5 ramp lanes are flat gate corridors
  // through it. wallZ is the rendered wall-top height (level 2 = 384).
  plateau: { radius: 1400, z: 128, cliffBand: 384, wallZ: 384 },
  // shoulder: extra half-width (one 256u cell) shared by the painted lane AND
  // the gameplay zone — heights quantize to vertices, so without it the gate
  // corridor pinches to a single vertex row; putting it in the manifest keeps
  // zoneAt/arrows and the painted terrain agreeing across the whole lane.
  ramps: { count: 5, width: 400, shoulder: 256 },
  // Deterministic level-1 field hillocks (mapgen decoration). moatClearance
  // is a full 256u grid cell so no raised bank touches the waterline after
  // vertex quantization; spawnClearance stays sub-cell on purpose — spawns
  // are points and a walkable 1-level bump near the ring is harmless, while
  // a 256u band here would empty the eligible ring entirely (2756..2744).
  // ratePct is high because the clearances leave an eligible ring only about
  // one grid cell wide — at 15% it painted a single ridge on the whole map.
  hillocks: { ratePct: 40, moatClearance: 256, spawnClearance: 150, rampLaneClearance: 200 },
  river: { flow: "cw" as const, currentSpeed: 110 },
  slow: { shallowPct: 30 },
  projectile: { waterSpeedPct: 60 },
} as const;

export type Vec2 = readonly [number, number];
export type Zone = "plateau" | "cliff" | "field" | "shallow" | "deep" | "rim";

export function distFromCenter(p: Vec2): number {
  const dx = p[0] - ARENA.center[0];
  const dy = p[1] - ARENA.center[1];
  return Math.sqrt(dx * dx + dy * dy);
}

export function angleOf(p: Vec2): number {
  const a = Math.atan2(p[1] - ARENA.center[1], p[0] - ARENA.center[0]);
  return a < 0 ? a + 2 * Math.PI : a;
}

/**
 * True inside a ramp arc across its full span: from just off the court edge
 * (r > plateau.radius), through the flat gate corridor in the wall ring,
 * across the dry moat bridge to the outer bank.
 */
export function isOnRamp(p: Vec2): boolean {
  const r = distFromCenter(p);
  if (r <= ARENA.plateau.radius || r > ARENA.moat.outer) return false;
  const halfAng = (ARENA.ramps.width / 2 + ARENA.ramps.shoulder) / Math.max(r, 1);
  const seg = (2 * Math.PI) / ARENA.ramps.count;
  const a = angleOf(p);
  for (let i = 0; i < ARENA.ramps.count; i++) {
    let d = Math.abs(a - i * seg);
    d = Math.min(d, 2 * Math.PI - d);
    if (d <= halfAng) return true;
  }
  return false;
}

/** Points on every ramp centerline at the given radius (bot waypoint anchors). */
function rampRing(radius: number): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  for (let i = 0; i < ARENA.ramps.count; i++) {
    const a = (2 * Math.PI * i) / ARENA.ramps.count;
    pts.push({ x: ARENA.center[0] + radius * Math.cos(a), y: ARENA.center[1] + radius * Math.sin(a) });
  }
  return pts;
}

/** Outer end of each ramp: where its dry bridge meets the far moat bank. */
export function rampEntryPoints(): { x: number; y: number }[] {
  return rampRing(ARENA.moat.outer);
}

/** Inner end of each ramp: where its gate corridor opens onto the court. */
export function rampTopPoints(): { x: number; y: number }[] {
  return rampRing(ARENA.plateau.radius);
}

export function zoneAt(p: Vec2): Zone {
  const r = distFromCenter(p);
  if (isOnRamp(p)) return "field"; // dry passable ramp lane (wall gate + moat bridge)
  const deepOuter = ARENA.moat.outer - ARENA.moat.shallowBand; // 2250
  if (r <= ARENA.plateau.radius) return "plateau";
  if (r <= ARENA.plateau.radius + ARENA.plateau.cliffBand) return "cliff";
  if (r < ARENA.moat.inner) return "field";
  if (r < deepOuter) return "deep";
  if (r < ARENA.moat.outer) return "shallow";
  if (r < ARENA.rim.inner) return "field";
  if (r < ARENA.rim.outer) return "rim";
  return "field";
}

export function heightAt(p: Vec2): number {
  const z = zoneAt(p);
  switch (z) {
    case "plateau": return ARENA.plateau.z;
    case "cliff": return ARENA.plateau.wallZ; // the wall ring's flat top
    case "deep":
    case "shallow": return ARENA.moat.bedZ;
    case "rim": return ARENA.rim.z;
    default: return ARENA.field.z;
  }
}

/** Clockwise tangent × currentSpeed while in water; zero on dry land. */
export function currentVectorAt(p: Vec2): Vec2 {
  const z = zoneAt(p);
  if (z !== "shallow" && z !== "deep") return [0, 0];
  const dx = p[0] - ARENA.center[0];
  const dy = p[1] - ARENA.center[1];
  const r = Math.sqrt(dx * dx + dy * dy) || 1; // Math.hypot is unsupported by TSTL
  const rx = dx / r;
  const ry = dy / r;
  const s = ARENA.river.currentSpeed;
  return [ry * s, -rx * s]; // rotate radial -90° → clockwise
}

/** Samples a straight segment; true if any sample is in the moat. */
export function segmentCrossesWater(a: Vec2, b: Vec2): boolean {
  const len = Math.sqrt((b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2);
  const steps = Math.max(24, Math.ceil(len / 50));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p: Vec2 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const z = zoneAt(p);
    if (z === "shallow" || z === "deep") return true;
  }
  return false;
}

const ARROW_CLEARANCE = 100; // arrows fly ~100u above ground; a wall taller than this blocks

/** First uphill cliff/rim the arrow path hits, as distance along dir; else null. */
export function arrowCliffImpact(origin: Vec2, dir: Vec2, range: number): number | null {
  const launchZ = heightAt(origin);
  const steps = Math.max(8, Math.floor(range / 50));
  for (let i = 1; i <= steps; i++) {
    const dist = (range * i) / steps;
    const p: Vec2 = [origin[0] + dir[0] * dist, origin[1] + dir[1] * dist];
    const z = zoneAt(p);
    if ((z === "cliff" || z === "rim") && heightAt(p) > launchZ + ARROW_CLEARANCE) {
      return dist;
    }
  }
  return null;
}

/** Launch-time terrain effects: clamp range at a cliff, slow speed over water. */
export function terrainLaunchAdjust(params: {
  origin: Vec2; dir: Vec2; range: number; speed: number;
}): { speed: number; distance: number } {
  const { origin, dir, range, speed } = params;
  const cliff = arrowCliffImpact(origin, dir, range);
  const distance = cliff ?? range;
  const end: Vec2 = [origin[0] + dir[0] * distance, origin[1] + dir[1] * distance];
  const wet = segmentCrossesWater(origin, end);
  const adjSpeed = wet ? speed * (ARENA.projectile.waterSpeedPct / 100) : speed;
  return { speed: adjSpeed, distance };
}
