import { describe, expect, it } from "vitest";
import { applyReport, isRankedEligible, profileFor, type MatchReport, type StoredPlayer } from "./stats";

const player = (steamId: string, kills: number, won = false) => ({
    steamId,
    name: `p-${steamId}`,
    kills,
    won,
});

const baseReport = (over: Partial<MatchReport> = {}): MatchReport => ({
    matchId: "m1",
    isTestMode: false,
    humanCount: 2,
    players: [player("76561198000000001", 7, true), player("76561198000000002", 3)],
    ...over,
});

describe("isRankedEligible", () => {
    it("test mode always ranked", () => {
        expect(isRankedEligible({ isTestMode: true, humanCount: 0 })).toBe(true);
    });
    it("real match needs >=2 humans", () => {
        expect(isRankedEligible({ isTestMode: false, humanCount: 1 })).toBe(false);
        expect(isRankedEligible({ isTestMode: false, humanCount: 2 })).toBe(true);
    });
});

describe("applyReport", () => {
    it("creates new players with correct math", () => {
        const { upserts, results } = applyReport(baseReport(), new Map());
        const winner = upserts.find(u => u.steamId === "76561198000000001")!;
        expect(winner).toMatchObject({ lifetimeKills: 7, wins: 1, matches: 1, score: 17 });
        const winnerResult = results.find(r => r.steamId === "76561198000000001")!;
        expect(winnerResult).toMatchObject({ killsDelta: 7, tier: "Wood", tierUp: false });
    });

    it("accumulates onto existing players and detects tierUp", () => {
        const existing = new Map<string, StoredPlayer>([
            ["76561198000000001", { steamId: "76561198000000001", name: "old", lifetimeKills: 20, wins: 0, matches: 3, score: 20 }],
        ]);
        const { upserts, results } = applyReport(baseReport(), existing);
        const p = upserts.find(u => u.steamId === "76561198000000001")!;
        expect(p.lifetimeKills).toBe(27); // 20 + 7 => crosses Bronze at 25
        const r = results.find(x => x.steamId === "76561198000000001")!;
        expect(r.tier).toBe("Bronze");
        expect(r.tierUp).toBe(true);
    });

    it("unranked report produces zero upserts but still returns results", () => {
        const { upserts, results } = applyReport(baseReport({ humanCount: 1 }), new Map());
        expect(upserts).toEqual([]);
        expect(results).toHaveLength(2);
        expect(results[0].killsDelta).toBe(0);
    });
});

describe("profileFor", () => {
    it("unknown steamId gets a zeroed profile", () => {
        expect(profileFor("765611980000000099", undefined)).toEqual({
            steamId: "765611980000000099",
            name: "",
            lifetimeKills: 0,
            wins: 0,
            tier: "Wood",
            unlockedClasses: [],
        });
    });
    it("known player derives tier + unlocks", () => {
        const stored: StoredPlayer = { steamId: "s", name: "n", lifetimeKills: 210, wins: 4, matches: 9, score: 250 };
        const p = profileFor("s", stored);
        expect(p.tier).toBe("Gold");
        expect(p.unlockedClasses.sort()).toEqual(["npc_dota_hero_ranger_custom", "npc_dota_hero_trapper_custom"]);
    });
});
