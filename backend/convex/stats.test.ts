import { convexTest } from "convex-test";
import { describe, expect, it } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";

// convex-test needs a map of the deployment's modules. import.meta.glob is a
// Vite feature available under the edge-runtime vitest environment.
const modules = import.meta.glob("./**/!(*.*.*)*.*s");

const ALICE = "76561198000000001";
const BOB = "76561198000000002";

const report = (matchId: string, aliceKills: number, aliceWon: boolean) => ({
    matchId,
    isTestMode: false,
    humanCount: 2, // >= 2 => ranked-eligible, so kills count
    players: [
        { steamId: ALICE, name: "Alice", kills: aliceKills, won: aliceWon },
        { steamId: BOB, name: "Bob", kills: 1, won: !aliceWon },
    ],
});

const lifetimeKillsOf = async (
    t: ReturnType<typeof convexTest>,
    steamId: string,
): Promise<number> => {
    const { profiles } = await t.query(internal.stats.getProfiles, { steamIds: [steamId] });
    return profiles[0].lifetimeKills;
};

describe("cross-match persistence", () => {
    it("accrues kills across two separate matches", async () => {
        const t = convexTest(schema, modules);

        // Match A: Alice gets 5 kills.
        await t.mutation(internal.stats.reportMatch, report("match-A", 5, true));
        expect(await lifetimeKillsOf(t, ALICE)).toBe(5);

        // Match B (fresh matchId): Alice gets 3 more. Lifetime must accrue.
        await t.mutation(internal.stats.reportMatch, report("match-B", 3, false));
        expect(await lifetimeKillsOf(t, ALICE)).toBe(8);
    });

    it("accrues wins across matches", async () => {
        const t = convexTest(schema, modules);
        await t.mutation(internal.stats.reportMatch, report("w1", 2, true));
        await t.mutation(internal.stats.reportMatch, report("w2", 2, true));
        const { profiles } = await t.query(internal.stats.getProfiles, { steamIds: [ALICE] });
        expect(profiles[0].wins).toBe(2);
    });

    it("is idempotent: replaying a matchId does not double-count", async () => {
        const t = convexTest(schema, modules);
        await t.mutation(internal.stats.reportMatch, report("dup", 5, false));
        await t.mutation(internal.stats.reportMatch, report("dup", 5, false)); // replay
        expect(await lifetimeKillsOf(t, ALICE)).toBe(5); // not 10
    });

    it("returns a zeroed profile for a never-seen player (fail-open)", async () => {
        const t = convexTest(schema, modules);
        const { profiles } = await t.query(internal.stats.getProfiles, {
            steamIds: ["76561198999999999"],
        });
        expect(profiles[0].lifetimeKills).toBe(0);
        expect(profiles[0].wins).toBe(0);
    });
});
