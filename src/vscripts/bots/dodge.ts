import { ThreatRecord, arrowPositionAt, threatExpired } from "./arrowTracker";
import { Vec2, add, cross, dist, dot, normalize, perp, scale, sub } from "./vec";

/**
 * Reflex-layer geometry (design spec §Reflex layer): given the threat
 * registry and the bot's position, decide what is about to hit and where to
 * step. Difficulty enters twice — `perceivedThreats` applies the tier's
 * reaction delay, and the CALLER rolls the tier's dodge chance before acting
 * on an assessment.
 */
export const SELF_RADIUS = 50;
export const THREAT_HORIZON_SECONDS = 1.5;
export const DODGE_STEP = 250;

export interface DodgeAssessment {
    record: ThreatRecord;
    timeToImpact: number;
    escape: Vec2;
}

/** Threats this bot can react to: not its own, not expired, and only reactionMs after launch. */
export function perceivedThreats(
    threats: ThreatRecord[],
    selfPlayerId: number,
    now: number,
    reactionMs: number,
): ThreatRecord[] {
    return threats.filter(
        t => t.casterPlayerId !== selfPlayerId && !threatExpired(t, now) && now - t.firedAt >= reactionMs / 1000,
    );
}

export function assessThreat(t: ThreatRecord, selfPos: Vec2, now: number): DodgeAssessment | undefined {
    if (t.kind === "zone") {
        if (now >= t.impactAt) return undefined;
        if (dist(selfPos, t.center) >= t.radius + SELF_RADIUS) return undefined;
        const timeToImpact = t.impactAt - now;
        if (timeToImpact > THREAT_HORIZON_SECONDS) return undefined;
        // Walk straight out of the circle, with margin.
        const away = normalize(sub(selfPos, t.center));
        return { record: t, timeToImpact, escape: add(t.center, scale(away, t.radius + SELF_RADIUS + 100)) };
    }

    const pos = arrowPositionAt(t, now);
    const toSelf = sub(selfPos, pos);
    const along = dot(toSelf, t.dir);
    if (along <= 0) return undefined; // already past us
    const remaining = t.distance - t.speed * (now - t.firedAt);
    if (along > remaining) return undefined; // lands short
    const side = cross(t.dir, toSelf) >= 0 ? 1 : (-1 as 1 | -1);
    const perpDist = Math.abs(cross(t.dir, toSelf));
    if (perpDist >= t.radius + SELF_RADIUS) return undefined; // passes wide
    const timeToImpact = along / t.speed;
    if (timeToImpact > THREAT_HORIZON_SECONDS) return undefined;
    // Step perpendicular to the arrow path, on the side we're already on.
    return { record: t, timeToImpact, escape: add(selfPos, scale(perp(t.dir, side as 1 | -1), DODGE_STEP)) };
}

export function mostUrgent(assessments: DodgeAssessment[]): DodgeAssessment | undefined {
    let best: DodgeAssessment | undefined;
    for (const a of assessments) {
        if (!best || a.timeToImpact < best.timeToImpact) best = a;
    }
    return best;
}
