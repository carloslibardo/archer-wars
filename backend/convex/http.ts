import { httpRouter } from "convex/server";
import { httpAction } from "./_generated/server";
import { internal } from "./_generated/api";
import { isAuthorized } from "./model/auth";

const http = httpRouter();

function unauthorized(): Response {
    return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
}

function ok(body: unknown): Response {
    return new Response(JSON.stringify(body), {
        status: 200,
        headers: { "Content-Type": "application/json" },
    });
}

http.route({
    path: "/profiles",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
        if (!isAuthorized(request.headers.get("X-AW-Secret"), process.env.AW_SHARED_SECRET)) {
            return unauthorized();
        }
        const body = await request.json();
        if (!Array.isArray(body?.steamIds)) {
            return new Response(JSON.stringify({ error: "steamIds required" }), { status: 400 });
        }
        const result = await ctx.runQuery(internal.stats.getProfiles, { steamIds: body.steamIds });
        return ok(result);
    }),
});

http.route({
    path: "/report",
    method: "POST",
    handler: httpAction(async (ctx, request) => {
        if (!isAuthorized(request.headers.get("X-AW-Secret"), process.env.AW_SHARED_SECRET)) {
            return unauthorized();
        }
        const body = await request.json();
        if (typeof body?.matchId !== "string" || !Array.isArray(body?.players)) {
            return new Response(JSON.stringify({ error: "matchId and players required" }), { status: 400 });
        }
        const result = await ctx.runMutation(internal.stats.reportMatch, {
            matchId: body.matchId,
            isTestMode: !!body.isTestMode,
            humanCount: Number(body.humanCount ?? 0),
            players: body.players.map((p: any) => ({
                steamId: String(p.steamId),
                name: String(p.name ?? ""),
                kills: Number(p.kills ?? 0),
                won: !!p.won,
            })),
        });
        return ok(result);
    }),
});

export default http;
