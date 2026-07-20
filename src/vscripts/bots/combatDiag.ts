/**
 * Shared combat-liveness counters (diagnostics only, no gameplay effect).
 * BotAgent increments on each decision-path branch; BotEngine's heartbeat
 * prints and resets them every interval. Purpose: the 2026-07-07 EngineDrive
 * smoke showed bots engaged with castable arrows yet zero kills for minutes —
 * these counters localize WHERE the engage path stops (hold-fire gate, kit
 * plan, arrow attempt, actual cast).
 */
export const combatDiag = {
    engageTicks: 0,
    windupHolds: 0,
    holdFireSkips: 0,
    kitPlans: 0,
    arrowAttempts: 0,
    arrowNotCastable: 0,
    arrowCasts: 0,
};

/**
 * Verbose per-bot diagnostics (currently the BotAgent FSM transition log).
 * Off by default: with ten bots those prints are per-transition console spam in
 * a retail match, while the counters above already summarize the same activity
 * once per heartbeat. Tools mode + `archer_wars_bot_diag 1` turns them on.
 *
 * Read once and cached — a convar lookup per bot per tick is pure overhead, and
 * the typeof guards keep the pure-vitest environment (no Dota globals) working.
 */
let verboseCached: boolean | undefined;

export function botDiagVerbose(): boolean {
    if (verboseCached === undefined) {
        verboseCached =
            typeof IsInToolsMode !== "undefined" &&
            IsInToolsMode() &&
            typeof Convars !== "undefined" &&
            (Convars.GetInt("archer_wars_bot_diag") ?? 0) > 0;
    }
    return verboseCached;
}

export function drainCombatDiag(): string {
    const d = combatDiag;
    const line =
        `engage=${d.engageTicks} windup=${d.windupHolds} holdSkip=${d.holdFireSkips} kitPlan=${d.kitPlans} ` +
        `arrowTry=${d.arrowAttempts} arrowBlocked=${d.arrowNotCastable} arrowCast=${d.arrowCasts}`;
    d.engageTicks = 0;
    d.windupHolds = 0;
    d.holdFireSkips = 0;
    d.kitPlans = 0;
    d.arrowAttempts = 0;
    d.arrowNotCastable = 0;
    d.arrowCasts = 0;
    return line;
}
