/**
 * Pure stats math — no Convex context, fully unit-testable. HTTP actions
 * (`../http.ts`) do IO (read existing rows, write upserts) around these.
 */
import {
    scoreFor,
    tierForKills,
    unlockedClassesFor,
    type TierName,
} from "../../../src/vscripts/common/progression";

export interface ReportedPlayer {
    steamId: string;
    name: string;
    kills: number;
    won: boolean;
}

export interface MatchReport {
    matchId: string;
    isTestMode: boolean;
    humanCount: number;
    players: ReportedPlayer[];
}

export interface StoredPlayer {
    steamId: string;
    name: string;
    lifetimeKills: number;
    wins: number;
    matches: number;
    score: number;
}

export interface PlayerResult {
    steamId: string;
    killsDelta: number;
    lifetimeKills: number;
    wins: number;
    tier: TierName;
    tierUp: boolean;
}

/** Ranked gate (design spec §"Decisions" #4). */
export function isRankedEligible(report: Pick<MatchReport, "isTestMode" | "humanCount">): boolean {
    return report.isTestMode || report.humanCount >= 2;
}

export function applyReport(
    report: MatchReport,
    existing: Map<string, StoredPlayer>,
): { upserts: StoredPlayer[]; results: PlayerResult[] } {
    const ranked = isRankedEligible(report);
    const upserts: StoredPlayer[] = [];
    const results: PlayerResult[] = [];

    for (const p of report.players) {
        const prev = existing.get(p.steamId);
        const prevKills = prev?.lifetimeKills ?? 0;
        const killsDelta = ranked ? p.kills : 0;
        const winsDelta = ranked && p.won ? 1 : 0;
        const lifetimeKills = prevKills + killsDelta;
        const wins = (prev?.wins ?? 0) + winsDelta;

        if (ranked) {
            upserts.push({
                steamId: p.steamId,
                name: p.name || prev?.name || "",
                lifetimeKills,
                wins,
                matches: (prev?.matches ?? 0) + 1,
                score: scoreFor(lifetimeKills, wins),
            });
        }

        results.push({
            steamId: p.steamId,
            killsDelta,
            lifetimeKills,
            wins,
            tier: tierForKills(lifetimeKills),
            tierUp: tierForKills(prevKills) !== tierForKills(lifetimeKills),
        });
    }

    return { upserts, results };
}

export function profileFor(
    steamId: string,
    stored: StoredPlayer | undefined,
): {
    steamId: string;
    name: string;
    lifetimeKills: number;
    wins: number;
    tier: TierName;
    unlockedClasses: string[];
} {
    const lifetimeKills = stored?.lifetimeKills ?? 0;
    return {
        steamId,
        name: stored?.name ?? "",
        lifetimeKills,
        wins: stored?.wins ?? 0,
        tier: tierForKills(lifetimeKills),
        unlockedClasses: unlockedClassesFor(lifetimeKills),
    };
}
