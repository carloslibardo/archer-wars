import { internalMutation, internalQuery } from "./_generated/server";
import { v } from "convex/values";
import { applyReport, profileFor, type MatchReport, type StoredPlayer } from "./model/stats";

const reportedPlayer = v.object({
    steamId: v.string(),
    name: v.string(),
    kills: v.number(),
    won: v.boolean(),
});

export const getProfiles = internalQuery({
    args: { steamIds: v.array(v.string()) },
    handler: async (ctx, { steamIds }) => {
        const profiles = [];
        for (const steamId of steamIds) {
            const row = await ctx.db
                .query("players")
                .withIndex("by_steamId", q => q.eq("steamId", steamId))
                .unique();
            profiles.push(profileFor(steamId, row ?? undefined));
        }
        return { profiles };
    },
});

export const reportMatch = internalMutation({
    args: {
        matchId: v.string(),
        isTestMode: v.boolean(),
        humanCount: v.number(),
        players: v.array(reportedPlayer),
    },
    handler: async (ctx, report) => {
        // Idempotency: a matchId we've seen returns its stored results verbatim.
        const seen = await ctx.db
            .query("matches")
            .withIndex("by_matchId", q => q.eq("matchId", report.matchId))
            .unique();
        if (seen) return JSON.parse(seen.resultsJson);

        const existing = new Map<string, StoredPlayer>();
        for (const p of report.players) {
            const row = await ctx.db
                .query("players")
                .withIndex("by_steamId", q => q.eq("steamId", p.steamId))
                .unique();
            if (row) {
                existing.set(p.steamId, {
                    steamId: row.steamId,
                    name: row.name,
                    lifetimeKills: row.lifetimeKills,
                    wins: row.wins,
                    matches: row.matches,
                    score: row.score,
                });
            }
        }

        const { upserts, results } = applyReport(report as MatchReport, existing);

        for (const up of upserts) {
            const row = await ctx.db
                .query("players")
                .withIndex("by_steamId", q => q.eq("steamId", up.steamId))
                .unique();
            if (row) await ctx.db.patch(row._id, { ...up, updatedAt: Date.now() });
            else await ctx.db.insert("players", { ...up, updatedAt: Date.now() });
        }

        const response = { results };
        await ctx.db.insert("matches", { matchId: report.matchId, resultsJson: JSON.stringify(response) });
        return response;
    },
});
