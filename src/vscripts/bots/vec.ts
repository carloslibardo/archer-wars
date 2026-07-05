/**
 * Plain 2D vector math for the bot engine's pure decision layers.
 *
 * Deliberately NOT the engine's `Vector` userdata — these are plain objects
 * so aim/dodge/target logic runs under vitest with no Dota runtime. The
 * engine-facing layers (`botAgent`/`perception`) convert at the boundary.
 */
export interface Vec2 {
    x: number;
    y: number;
}

export function vec(x: number, y: number): Vec2 {
    return { x, y };
}

export function add(a: Vec2, b: Vec2): Vec2 {
    return { x: a.x + b.x, y: a.y + b.y };
}

export function sub(a: Vec2, b: Vec2): Vec2 {
    return { x: a.x - b.x, y: a.y - b.y };
}

export function scale(a: Vec2, s: number): Vec2 {
    return { x: a.x * s, y: a.y * s };
}

export function len(a: Vec2): number {
    return Math.sqrt(a.x * a.x + a.y * a.y);
}

export function dist(a: Vec2, b: Vec2): number {
    return len(sub(a, b));
}

export function dot(a: Vec2, b: Vec2): number {
    return a.x * b.x + a.y * b.y;
}

/** 2D cross product (z component). Positive = b is counter-clockwise of a. */
export function cross(a: Vec2, b: Vec2): number {
    return a.x * b.y - a.y * b.x;
}

/** Unit vector; the zero vector falls back to +x so callers never divide by 0. */
export function normalize(a: Vec2): Vec2 {
    const l = len(a);
    if (l === 0) return { x: 1, y: 0 };
    return { x: a.x / l, y: a.y / l };
}

/** Perpendicular: side 1 rotates +90° (counter-clockwise), -1 rotates -90°. */
export function perp(a: Vec2, side: 1 | -1): Vec2 {
    return side === 1 ? { x: -a.y, y: a.x } : { x: a.y, y: -a.x };
}

export function rotate(a: Vec2, radians: number): Vec2 {
    const c = Math.cos(radians);
    const s = Math.sin(radians);
    return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}
