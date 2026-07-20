/**
 * Ruin blocker circles (War3-fidelity 2026-07-09 Phase 2 — ruins as
 * line-of-sight cover; densified Phase 3 Task P3-3 — Carlos: "more ruins" now
 * that the moat/plateau/mounts/ramps are gone and the flat field needs more
 * cover). Deterministic FORMULA placement (no `random` module, no
 * wall-clock): two concentric rings, offset from each other so the 10 ruins
 * interleave instead of stacking radially.
 *
 * Keep-outs (verified by the "denser ruin field" describe block in
 * arenaManifest.test.ts, which computes real numbers rather than trusting
 * this comment):
 *  - inside the play box (halfWidth/halfHeight 4300) with margin: both ring
 *    radii (3400, 1800) plus the max ruin radius (280) stay well inside.
 *  - outside the spawn ring: the outer ring (3400, count 5, offset 45°)
 *    reuses the exact pre-P3-3 ring geometry — its angles sit 9° off every
 *    spawn slot (36° apart), proven spawn-safe. The inner ring (1800) is far
 *    enough inboard that the radial gap alone (spawnRadius 3800 - 1800 =
 *    2000) clears any spawn regardless of angle.
 *  - off both shop points (shopPoints(): origin + the second shop) — the
 *    origin shop is cleared the same way (ring radius minus max ruin radius
 *    both exceed the 600 keep-out with room to spare); the second shop
 *    (magnitude ~3600) is far enough from both ring radii that the worst-case
 *    angle-aligned gap still clears 600+radius. Checked per-ruin in the test,
 *    not just assumed from the ring geometry.
 *  - center stays clear (inner ring radius 1800 minus the max ruin radius 280
 *    leaves >1200u of open ground) so the opening clash has room to fight in.
 *  - min-spacing between every ruin pair (outer-outer/inner-inner ring
 *    chords, outer-inner cross-ring gap) comfortably clears radius+radius
 *    with margin — see the pairwise-distance test.
 *
 * Radius varies 200-280 per ruin via a fixed index-driven fractional hash
 * (pure arithmetic on `idx`, no randomness) for visual variety without
 * touching center/spacing determinism.
 */
const RUIN_RINGS: readonly { radius: number; count: number; offsetDeg: number }[] = [
  { radius: 3400, count: 5, offsetDeg: 45 }, // outer — same geometry as the pre-P3-3 5-ruin ring
  { radius: 1800, count: 5, offsetDeg: 0 },  // inner — interleaved, radial gap alone clears spawns/shop2
];
const RUIN_RADIUS_MIN = 200;
const RUIN_RADIUS_MAX = 280;

function computeRuins(): { x: number; y: number; radius: number }[] {
  const pts: { x: number; y: number; radius: number }[] = [];
  let idx = 0;
  for (const ring of RUIN_RINGS) {
    const seg = (2 * Math.PI) / ring.count;
    const offset = (ring.offsetDeg * Math.PI) / 180;
    for (let i = 0; i < ring.count; i++) {
      const a = seg * i + offset;
      // Deterministic fractional hash of idx (pure arithmetic, no random
      // module/wall-clock) driving the 200-280 radius jitter for variety.
      const t = ((idx * 2654435761) % 1000) / 1000;
      const radius = RUIN_RADIUS_MIN + (RUIN_RADIUS_MAX - RUIN_RADIUS_MIN) * t;
      pts.push({
        x: ring.radius * Math.cos(a),
        y: ring.radius * Math.sin(a),
        radius,
      });
      idx++;
    }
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

/**
 * 4-decimal round shared by the arena.json exporter and its contract test.
 * Ring-slot trig differs by 1 ULP between ARM libm (where arena.json gets
 * committed) and CI's x64 libm — enough to trip the drift gate on values
 * like -1456.2305898749055 vs ...057. 0.0001 Hammer units is far below any
 * geometric tolerance, and rounding makes the export deterministic.
 */
export function roundForExport(value: number): number {
  return Math.round(value * 1e4) / 1e4;
}
