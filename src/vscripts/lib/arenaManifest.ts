/**
 * Ruin blocker circles (War3-fidelity 2026-07-09 Phase 2 — ruins as
 * line-of-sight cover). Deterministic FORMULA placement (no `random` module,
 * no wall-clock). Ring radius 3400 sits inside the play box (halfWidth/
 * halfHeight 4300) with margin to spare, so a ruin's blocker circle (radius
 * 240) never crosses the box edge.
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
 * Single source of truth for the Archer Wars arena. Pure data + pure
 * geometry — NO game API, unit-tested on Mac. Consumed by (a) the runtime
 * terrain gameplay and (b) mapgen (via arena.json).
 * All radii/heights in Dota units from center. Numbers are DESIGN-FRESH knobs.
 *
 * Flattened interior (War3-fidelity 2026-07-09 Phase 3): the moat/river,
 * central plateau, field mounts, and ramps are gone — the whole play box is
 * a flat clearing at `field.z`. Only the box boundary (Phase 1) and the box
 * rim wall (Task 5.5, keyed off `play` via boxEdgeInset) remain outside the
 * flat interior, plus the Phase 2 ruins as the only cover.
 */
export const ARENA = {
  center: [0, 0] as const,
  spawnRadius: 3800,
  // rim wall: 128 -> 600 over 200u (~67°) — GridNav blocks slopes over ~45°
  rim: { inner: 4300, outer: 4500, z: 600, blocking: true },
  field: { z: 128 },
  // Deterministic level-1 field hillocks (mapgen decoration). Kept even
  // though the moat/ramp geometry it was originally clearance-tuned against
  // is gone (Phase 3 flatten) — mapgen/terrain.py and mapgen/trees.py still
  // read this field (moatClearance/rampLaneClearance keys included), and
  // re-tuning/removing it is python-side mapgen work (Phase 3 P3-2/P3-3),
  // not this TS flatten. Left inert-but-present on purpose; do not delete
  // here without also updating those consumers in the same change.
  hillocks: { ratePct: 40, moatClearance: 256, spawnClearance: 150, rampLaneClearance: 200 },
  // Camera clamp (2026-07-07 playtest: "map looks infinite — not respecting
  // the boundaries") — rim.outer + 300 margin: the rim wall stays fully in
  // frame at the edge, the void beyond it never does. Applied per player at
  // the horn via SetCameraBoundsForPlayers (GameMode.StartGame).
  cameraBound: 4800,
  // Rectangular play boundary (War3-fidelity 2026-07-09). The entire
  // interior inside this box is flat field (Phase 3) — see heightAt/zoneAt.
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
export type Zone = "field" | "rim";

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
 * The 2 shop locations (map-v2): the arena-center shop plus a second fixed
 * point out west. The west point used to be a field mount's flat top (see
 * the removed `mountCenters()`, Phase 3 flatten) — the interior is now flat
 * everywhere, so the coordinate is kept as a literal so the two-shop split
 * (a map-v2 design choice unrelated to elevation) doesn't change.
 */
const SECOND_SHOP: Vec2 = [-3423.8, 1112.5];

export function shopPoints(): Vec2[] {
  return [ARENA.center, SECOND_SHOP];
}

function lerp(a: number, b: number, t: number): number {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return a + (b - a) * c;
}

/**
 * Ground height, mirroring mapgen/mesh_heights.py band-for-band — the same
 * profile the mesh terrain is generated from, so gameplay and geometry agree.
 * Flattened (Phase 3): flat field everywhere inside the play box, graded up
 * to the rim wall outside it, flat rim top beyond that.
 */
export function heightAt(p: Vec2): number {
  const inset = boxEdgeInset(p);
  if (inset >= 0) return ARENA.field.z;
  const wallWidth = ARENA.rim.outer - ARENA.rim.inner;
  if (inset > -wallWidth) return lerp(ARENA.field.z, ARENA.rim.z, -inset / wallWidth);
  return ARENA.rim.z;
}

export function zoneAt(p: Vec2): Zone {
  return boxEdgeInset(p) >= 0 ? "field" : "rim";
}

const ARROW_CLEARANCE = 100; // arrows fly ~100u above ground; a wall taller than this blocks

/** First uphill rim wall the arrow path hits, as distance along dir; else null. */
export function arrowCliffImpact(origin: Vec2, dir: Vec2, range: number): number | null {
  const launchZ = heightAt(origin);
  const steps = Math.max(8, Math.floor(range / 50));
  for (let i = 1; i <= steps; i++) {
    const dist = (range * i) / steps;
    const p: Vec2 = [origin[0] + dir[0] * dist, origin[1] + dir[1] * dist];
    const z = zoneAt(p);
    if (z === "rim" && heightAt(p) > launchZ + ARROW_CLEARANCE) {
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

/** Launch-time terrain effects: clamp range at the rim wall or a ruin. */
export function terrainLaunchAdjust(params: {
  origin: Vec2; dir: Vec2; range: number; speed: number;
}): { speed: number; distance: number } {
  const { origin, dir, range, speed } = params;
  const cliff = arrowCliffImpact(origin, dir, range);
  const ruin = ruinBlockImpact(origin, dir, range);
  const distance = Math.min(range, cliff ?? range, ruin ?? range);
  return { speed, distance };
}
