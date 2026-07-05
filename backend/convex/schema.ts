import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
    players: defineTable({
        steamId: v.string(),
        name: v.string(),
        lifetimeKills: v.number(),
        wins: v.number(),
        matches: v.number(),
        score: v.number(),
        updatedAt: v.number(),
    }).index("by_steamId", ["steamId"]),

    // Idempotency ledger: one row per reported matchId, storing the results
    // payload so a duplicate report returns the original outcome verbatim.
    matches: defineTable({
        matchId: v.string(),
        resultsJson: v.string(),
    }).index("by_matchId", ["matchId"]),
});
