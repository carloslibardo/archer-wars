import { Vec2, add, dot, rotate, scale, sub } from "./vec";

/**
 * Shot-leading and aim-error model (design spec §Difficulty model).
 * Pure math — the caller supplies positions, velocity, projectile speed,
 * difficulty sigma, and an rng; gets back a world position to cast at.
 */

/**
 * First-order intercept: where to aim so a projectile at `projectileSpeed`
 * meets a target moving at constant `targetVel`. Solves
 * |rel + v·t| = s·t  →  (v·v - s²)t² + 2(rel·v)t + rel·rel = 0
 * for the smallest positive t. Falls back to the target's current position
 * when no positive solution exists (target outruns the projectile) or the
 * solution is absurdly far out (> 3 s).
 */
export function interceptPoint(shooter: Vec2, targetPos: Vec2, targetVel: Vec2, projectileSpeed: number): Vec2 {
    const rel = sub(targetPos, shooter);
    const a = dot(targetVel, targetVel) - projectileSpeed * projectileSpeed;
    const b = 2 * dot(rel, targetVel);
    const c = dot(rel, rel);

    let t: number | undefined;
    if (Math.abs(a) < 1e-6) {
        if (Math.abs(b) > 1e-6) t = -c / b;
    } else {
        const disc = b * b - 4 * a * c;
        if (disc >= 0) {
            const sq = Math.sqrt(disc);
            const t1 = (-b - sq) / (2 * a);
            const t2 = (-b + sq) / (2 * a);
            if (t1 > 0 && t2 > 0) t = Math.min(t1, t2);
            else if (t1 > 0) t = t1;
            else if (t2 > 0) t = t2;
        }
    }

    if (t === undefined || t <= 0 || t > 3) return targetPos;
    return add(targetPos, scale(targetVel, t));
}

/** Standard normal via Box-Muller. Consumes exactly two rng values. */
export function gaussian(rng: () => number): number {
    const u1 = Math.max(rng(), 1e-12); // guard log(0)
    const u2 = rng();
    return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Rotates the shooter→aim ray by a gaussian angle with the tier's sigma.
 * Angular (not positional) error: misses grow with range, like a human's.
 */
export function applyAimError(shooter: Vec2, aimPoint: Vec2, sigmaDeg: number, rng: () => number): Vec2 {
    if (sigmaDeg === 0) return aimPoint;
    const angle = (gaussian(rng) * sigmaDeg * Math.PI) / 180;
    return add(shooter, rotate(sub(aimPoint, shooter), angle));
}
