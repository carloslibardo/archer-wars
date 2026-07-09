/**
 * Ruin blocker circles (War3-fidelity 2026-07-09 Phase 2 — ruins as
 * line-of-sight cover). Deterministic FORMULA placement (no `random` module,
 * no wall-clock) — one ruin per ramp segment, offset 45° from the ramp
 * centerline so it sits in the wide gap between a ramp lane (angle =
 * seg*i, seg = 360/5 = 72°) and the next field mount (angle = seg*i +
 * mounts.angleOffsetDeg = seg*i + 18°): 45° is ~27° of arc clear of both.
 * Ring radius 3400 sits comfortably between the moat's outer bank (3000,
 * +400 margin) and the mounts' ring (3600, -200 margin), so a ruin's
 * blocker circle (radius 240) never overlaps the moat or a mount footprint.
 * This is the SINGLE coordinate source: exported into arena.json (via
 * scripts/export-arena.ts) and read there unchanged by both the compiled-map
 * prop placement (mapgen/ruins.py) and this module's own gameplay blocker
 * (ruinBlockImpact below) — props and blockers can never drift apart.
 */
const RUIN_RING_RADIUS = 3400;
const RUIN_COUNT = 5;
const RUIN_ANGLE_OFFSET_DEG = 45;
const RUIN_RADIUS = 240;

function computeRuins(): { x: number; y: number; radius: number }[] {
  const pts: { x: number; y: number; radius: number }[] = [];
  const seg = (2 * Math.PI) / RUIN_COUNT;
  const offset = (RUIN_ANGLE_OFFSET_DEG * Math.PI) / 180;
  for (let i = 0; i < RUIN_COUNT; i++) {
    const a = seg * i + offset;
    pts.push({
      x: RUIN_RING_RADIUS * Math.cos(a),
      y: RUIN_RING_RADIUS * Math.sin(a),
      radius: RUIN_RADIUS,
    });
  }
  return pts;
}

/**
 * Single source of truth for the concentric Archer Wars arena.
 * Pure data + pure geometry — NO game API, unit-tested on Mac.
 * Consumed by (a) the runtime terrain gameplay and (b) mapgen (via arena.json).
 * All radii/heights in Dota units from center. Numbers are DESIGN-FRESH knobs.
 */
export const ARENA = {
  center: [0, 0] as const,
  spawnRadius: 3800,
  // rim wall: 128 -> 600 over 200u (~67°) — GridNav blocks slopes over ~45°
  rim: { inner: 4300, outer: 4500, z: 600, blocking: true },
  field: { z: 128 },
  // Moat is a real graded ditch: banks 128 <-> 40 over 150u (~30°, WALKS —
  // the river is wadeable everywhere), flat bed at 40 between the banks.
  // waterZ is the render-only water plane; "in water" = ground below it.
  moat: { inner: 2400, bankInEnd: 2550, bankOutStart: 2850, outer: 3000, bedZ: 40, waterZ: 96 },
  // The center is a REAL raised plateau (mesh terrain, spike proven in-engine
  // 2026-07-06): GridNav is rasterized from mesh collision, so slopes under
  // ~45° walk and steeper block — no ramp tile pieces needed. Off-ramp the
  // flat top overhangs to topFlatEnd, then drops 384->128 by cliffDropEnd
  // (~53°, BLOCKS). On-ramp lanes grade 384->128 from radius to rampEnd
  // (~34°, WALKS).
  plateau: { radius: 1600, z: 384, topFlatEnd: 1664, cliffDropEnd: 1856, rampEnd: 1984 },
  // Field mountains ("montanhas", map-v2 playtest ask jul07): 5 flat-top
  // mounts out in the field ring, one per ramp segment at angle seg*i + 18°
  // — offset so no mount touches a ramp lane (>= 7.3° half-angle at r=3600)
  // or a spawn point (spawns sit at multiples of 36°; nearest mount center
  // is 18° = ~1130u of arc away, past the 570u base). Sides grade z ->
  // field.z over baseRadius - topRadius = 320u (~39°, WALKS) so every mount
  // is a climbable high-ground perch. Mount 2 (angle 162°) carries the
  // second shop on its top (see shopPoints()).
  mounts: { ringRadius: 3600, topRadius: 250, baseRadius: 570, z: 384, angleOffsetDeg: 18 },
  // shoulder: extra half-width shared by the graded lane AND the gameplay
  // zone so zoneAt/arrows and the generated mesh agree across the whole lane.
  ramps: { count: 5, width: 400, shoulder: 256 },
  // Deterministic level-1 field hillocks (mapgen decoration). moatClearance
  // is a full 256u grid cell so no raised bank touches the waterline after
  // vertex quantization; spawnClearance stays sub-cell on purpose — spawns
  // are points and a walkable 1-level bump near the ring is harmless, while
  // a 256u band here would empty the eligible ring entirely (2756..2744).
  // ratePct is high because the clearances leave an eligible ring only about
  // one grid cell wide — at 15% it painted a single ridge on the whole map.
  hillocks: { ratePct: 40, moatClearance: 256, spawnClearance: 150, rampLaneClearance: 200 },
  // Camera clamp (2026-07-07 playtest: "map looks infinite — not respecting
  // the boundaries") — rim.outer + 300 margin: the rim wall stays fully in
  // frame at the edge, the void beyond it never does. Applied per player at
  // the horn via SetCameraBoundsForPlayers (GameMode.StartGame).
  cameraBound: 4800,
  river: { flow: "cw" as const, currentSpeed: 110 },
  slow: { shallowPct: 30 },
  projectile: { waterSpeedPct: 60 },
  // Rectangular play boundary (War3-fidelity 2026-07-09). Square at rim.inner
  // for Phase 1 (shape-only). Interior bands (moat/plateau/mounts) unchanged.
  play: { halfWidth: 4300, halfHeight: 4300 },
  // Ruin blocker circles (Phase 2, War3-fidelity 2026-07-09) — see
  // computeRuins() above for the placement formula and why it's collision-free.
  ruins: computeRuins(),
} as const;

/** Largest circle that fits inside the box — kept for the few consumers that
 * still take a scalar radius (e.g. the inscribed spawn ring). */
export const MAX_PLAY_RADIUS = Math.min(ARENA.play.halfWidth, ARENA.play.halfHeight);

/** Pure clamp: clamps `p` to the axis-aligned play box; `clamped` flags a move. */
export function clampToArena(p: Vec2): { x: number; y: number; clamped: boolean } {
  const minX = ARENA.center[0] - ARENA.play.halfWidth;
  const maxX = ARENA.center[0] + ARENA.play.halfWidth;
  const minY = ARENA.center[1] - ARENA.play.halfHeight;
  const maxY = ARENA.center[1] + ARENA.play.halfHeight;
  const cx = Math.min(maxX, Math.max(minX, p[0]));
  const cy = Math.min(maxY, Math.max(minY, p[1]));
  return { x: cx, y: cy, clamped: cx !== p[0] || cy !== p[1] };
}

/**
 * Signed distance to the nearest play-box wall: positive/zero inside the box,
 * negative outside — magnitude is the distance to whichever wall (x or y) is
 * closer. Box-edge (Chebyshev-style) metric for the outer rim band, replacing
 * the old radial `r = sqrt(x²+y²)` test so the rim wall follows the
 * rectangular play box, not a circle (War3-fidelity 2026-07-09, Task 5.5).
 * Mirrors mapgen/mesh_heights.py `box_edge_inset` band-for-band.
 */
export function boxEdgeInset(p: Vec2): number {
  const dx = ARENA.play.halfWidth - Math.abs(p[0] - ARENA.center[0]);
  const dy = ARENA.play.halfHeight - Math.abs(p[1] - ARENA.center[1]);
  return Math.min(dx, dy);
}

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
 * True inside a ramp arc across its full span: from just off the plateau lip
 * (r > plateau.radius), down the graded lane, across the dry moat bridge to
 * the outer bank.
 */
export function isOnRamp(p: Vec2): boolean {
  const r = distFromCenter(p);
  // 1e-6 slack: rampEntryPoints() sits exactly ON moat.outer, and cos/sin
  // rounding can land it a hair outside (3000.0000000005 at 3000).
  if (r <= ARENA.plateau.radius || r > ARENA.moat.outer + 1e-6) return false;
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

/** Flat-top centers of the 5 field mounts (see ARENA.mounts for placement). */
export function mountCenters(): { x: number; y: number }[] {
  const pts: { x: number; y: number }[] = [];
  const seg = (2 * Math.PI) / ARENA.ramps.count;
  const offset = (ARENA.mounts.angleOffsetDeg * Math.PI) / 180;
  for (let i = 0; i < ARENA.ramps.count; i++) {
    const a = seg * i + offset;
    pts.push({
      x: ARENA.center[0] + ARENA.mounts.ringRadius * Math.cos(a),
      y: ARENA.center[1] + ARENA.mounts.ringRadius * Math.sin(a),
    });
  }
  return pts;
}

/**
 * The 2 shop locations (map-v2): the plateau-center ambush-bait shop plus a
 * second shop on mount 2's flat top (the far-west perch). Derived, never
 * hand-typed, so mesh + gameplay + UI can't disagree about where shops are.
 */
export function shopPoints(): Vec2[] {
  const west = mountCenters()[2];
  return [ARENA.center, [west.x, west.y]];
}

/** Mount surface height at p, or undefined when p is off every mount. */
export function mountHeightAt(p: Vec2): number | undefined {
  const { topRadius, baseRadius, z } = ARENA.mounts;
  for (const c of mountCenters()) {
    const d = Math.sqrt((p[0] - c.x) ** 2 + (p[1] - c.y) ** 2);
    if (d <= topRadius) return z;
    if (d < baseRadius) return lerp(z, ARENA.field.z, (d - topRadius) / (baseRadius - topRadius));
  }
  return undefined;
}

function lerp(a: number, b: number, t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return a + (b - a) * c;
}

/**
 * Ground height, mirroring mapgen/mesh_heights.py band-for-band — the same
 * profile the mesh terrain is generated from, so gameplay and geometry agree.
 */
export function heightAt(p: Vec2): number {
  const r = distFromCenter(p);
  const { plateau, field, moat, rim } = ARENA;
  if (r <= plateau.radius) return plateau.z;
  const onRamp = isOnRamp(p);
  if (onRamp && r <= plateau.rampEnd) {
    // walkable gate: single straight grade from plateau lip to field
    return lerp(plateau.z, field.z, (r - plateau.radius) / (plateau.rampEnd - plateau.radius));
  }
  if (!onRamp && r <= plateau.topFlatEnd) return plateau.z;
  if (!onRamp && r <= plateau.cliffDropEnd) {
    return lerp(plateau.z, field.z, (r - plateau.topFlatEnd) / (plateau.cliffDropEnd - plateau.topFlatEnd));
  }
  if (r < moat.inner) return field.z;
  if (r <= moat.outer) {
    if (onRamp) return field.z; // dry bridge across the moat
    if (r <= moat.bankInEnd) return lerp(field.z, moat.bedZ, (r - moat.inner) / (moat.bankInEnd - moat.inner));
    if (r < moat.bankOutStart) return moat.bedZ;
    return lerp(moat.bedZ, field.z, (r - moat.bankOutStart) / (moat.outer - moat.bankOutStart));
  }
  // Rectangular play-box wall (War3-fidelity 2026-07-09, Task 5.5): the outer
  // rim band is keyed off the box edge, not radius. A diagonal point (e.g. a
  // box corner) can sit at a large radius while still being well inside the
  // box — it must stay flat field, not the old radial rim.z perch. Mounts
  // are checked first since their footprint reaches this far but never past
  // the box edge.
  const mountZ = mountHeightAt(p);
  if (mountZ !== undefined) return mountZ;
  const inset = boxEdgeInset(p);
  if (inset >= 0) return field.z;
  const wallWidth = rim.outer - rim.inner;
  if (inset > -wallWidth) return lerp(field.z, rim.z, -inset / wallWidth);
  return rim.z;
}

export function zoneAt(p: Vec2): Zone {
  const r = distFromCenter(p);
  if (r <= ARENA.plateau.radius) return "plateau";
  if (isOnRamp(p)) return "field"; // graded lane + dry bridge across the moat
  if (r <= ARENA.plateau.cliffDropEnd) return "cliff"; // overhang + blocking drop
  if (r < ARENA.moat.inner) return "field";
  if (r <= ARENA.moat.outer) {
    // in water = ground below the waterline; upper banks stay dry
    const h = heightAt(p);
    if (h <= ARENA.moat.bedZ) return "deep";
    if (h < ARENA.moat.waterZ) return "shallow";
    return "field";
  }
  // Box wall, not the old circle (Task 5.5) — see boxEdgeInset.
  return boxEdgeInset(p) >= 0 ? "field" : "rim";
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

/**
 * Nearest ruin (ARENA.ruins) the ray from `origin` along unit `dir` hits
 * within `range`, as a segment-vs-circle intersection distance; null when no
 * ruin lies on the path. `dir` must be a unit vector (same convention as
 * arrowCliffImpact). Ruins are line-of-sight cover (War3-fidelity 2026-07-09
 * Phase 2) — folded into terrainLaunchAdjust below so all 4 arrow abilities
 * get ruin-blocking for free, no per-ability change needed.
 */
export function ruinBlockImpact(origin: Vec2, dir: Vec2, range: number): number | null {
  let nearest: number | null = null;
  for (const ruin of ARENA.ruins) {
    const toRuinX = ruin.x - origin[0];
    const toRuinY = ruin.y - origin[1];
    const proj = toRuinX * dir[0] + toRuinY * dir[1]; // closest-approach distance along the ray
    if (proj < 0) continue; // ruin is behind the origin
    const perpX = toRuinX - proj * dir[0];
    const perpY = toRuinY - proj * dir[1];
    const perpDist2 = perpX * perpX + perpY * perpY;
    const r2 = ruin.radius * ruin.radius;
    if (perpDist2 > r2) continue; // ray passes outside the ruin's circle
    const halfChord = Math.sqrt(r2 - perpDist2);
    const entry = Math.max(0, proj - halfChord); // clamp: origin can start inside the circle
    if (entry > range) continue;
    if (nearest === null || entry < nearest) nearest = entry;
  }
  return nearest;
}

/** Launch-time terrain effects: clamp range at a cliff or ruin, slow speed over water. */
export function terrainLaunchAdjust(params: {
  origin: Vec2; dir: Vec2; range: number; speed: number;
}): { speed: number; distance: number } {
  const { origin, dir, range, speed } = params;
  const cliff = arrowCliffImpact(origin, dir, range);
  const ruin = ruinBlockImpact(origin, dir, range);
  const distance = Math.min(range, cliff ?? range, ruin ?? range);
  const end: Vec2 = [origin[0] + dir[0] * distance, origin[1] + dir[1] * distance];
  const wet = segmentCrossesWater(origin, end);
  const adjSpeed = wet ? speed * (ARENA.projectile.waterSpeedPct / 100) : speed;
  return { speed: adjSpeed, distance };
}
