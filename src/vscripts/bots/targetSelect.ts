import { Vec2, dist } from "./vec";

/**
 * ENGAGE-state target scoring (design spec §FSM states): closer is better,
 * lower HP is better, a finishable target is worth a detour, and the current
 * target gets a stickiness bonus so bots don't flip-flop mid-fight the way
 * no human would.
 */
export interface TargetCandidate {
    /** Same field name EnemyInfo uses, so a perception snapshot passes straight in. */
    playerId: number;
    pos: Vec2;
    hpPct: number;
}

const DISTANCE_WEIGHT = 1 / 1000; // -1 score per 1000 units
const LOW_HP_WEIGHT = 1.2;
const FINISHER_BONUS = 0.8;
const FINISHER_HP_PCT = 0.25;
const STICKINESS_BONUS = 0.4;

export function selectTarget(
    selfPos: Vec2,
    candidates: TargetCandidate[],
    currentTargetId?: number,
): number | undefined {
    let bestId: number | undefined;
    let bestScore = -Infinity;
    for (const c of candidates) {
        let score = -dist(selfPos, c.pos) * DISTANCE_WEIGHT + (1 - c.hpPct) * LOW_HP_WEIGHT;
        if (c.hpPct <= FINISHER_HP_PCT) score += FINISHER_BONUS;
        if (c.playerId === currentTargetId) score += STICKINESS_BONUS;
        if (score > bestScore) {
            bestScore = score;
            bestId = c.playerId;
        }
    }
    return bestId;
}
