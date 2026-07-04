/**
 * Pure catch-up-XP curve for the comeback economy (design spec §1 / dossier
 * "Economy": "no gold lost on death, and a passive experience gain for players
 * who are behind — an explicit catch-up/rubber-banding design").
 *
 * The dossier doesn't recover an exact formula (patch history is unarchived —
 * see dossier Unknowns #1), so the curve itself is DESIGN-FRESH: linear in the
 * kill gap, clamped to a max per-tick bonus, zero for the leader/tied players.
 * Kept as pure math so the shape of the curve is directly testable and tunable
 * without touching engine wiring in `systems/comeback.ts`.
 */

export const CATCHUP_XP_PER_KILL_GAP = 15;
export const CATCHUP_XP_MAX_PER_TICK = 180;

/**
 * Computes the bonus XP a trailing player should receive on a single catch-up
 * tick, given their kill count and the current leader's kill count.
 *
 * Players tied with or ahead of the leader get 0 — only trailing players catch up.
 */
export function computeCatchupXp(playerKills: number, leaderKills: number): number {
    const gap = leaderKills - playerKills;
    if (gap <= 0) return 0;
    return Math.min(CATCHUP_XP_MAX_PER_TICK, gap * CATCHUP_XP_PER_KILL_GAP);
}

/**
 * Computes catch-up XP for every player given a map of playerId -> kills.
 * Returns only players who should receive a nonzero bonus this tick.
 */
export function computeCatchupXpForAll(killsByPlayer: ReadonlyMap<number, number>): Map<number, number> {
    let leaderKills = 0;
    for (const kills of killsByPlayer.values()) {
        if (kills > leaderKills) leaderKills = kills;
    }

    const result = new Map<number, number>();
    for (const [playerId, kills] of killsByPlayer) {
        const bonus = computeCatchupXp(kills, leaderKills);
        if (bonus > 0) result.set(playerId, bonus);
    }
    return result;
}
