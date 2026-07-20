import { TIER_LOCKED_HEROES, nextTierProgress } from "../common/progression";
import { postJson } from "../lib/httpJson";
import { ScoreTracker } from "../lib/score";
import { e2eEnabled } from "./e2eBots";
import { MAX_PLAYER_SLOTS } from "../lib/playerSlots";

interface Profile {
    steamId: string;
    name: string;
    lifetimeKills: number;
    wins: number;
    tier: string;
    unlockedClasses: string[];
}

/**
 * Cross-match progression (design spec 2026-07-05): fetches SteamID-keyed
 * profiles when the match goes live, gates tier-locked class picks
 * server-side, and reports the match outcome once at POST_GAME. Fail-open
 * everywhere: with no backend every player is a zeroed Wood profile and the
 * base 4 archers all work.
 */
export class Progression {
    /** playerId -> profile. Empty until fetchProfiles' response lands. */
    private profiles = new Map<PlayerID, Profile>();
    private reported = false;
    private fetched = false;

    constructor(private readonly score: ScoreTracker) {}

    /** SteamIDs for seated human players (bots/fake clients excluded). */
    private seatedHumans(): { playerId: PlayerID; steamId: string }[] {
        const humans: { playerId: PlayerID; steamId: string }[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (PlayerResource.IsFakeClient(playerId)) continue;
            const steamId = tostring(PlayerResource.GetSteamID(playerId));
            if (steamId === "0") continue;
            humans.push({ playerId, steamId });
        }
        return humans;
    }

    public fetchProfiles(): void {
        if (this.fetched) return;
        const humans = this.seatedHumans();
        if (humans.length === 0) return; // no humans yet — let a later state retry
        this.fetched = true;
        const steamIds = humans.map(h => h.steamId);
        postJson("/profiles", { steamIds }, result => {
            const profiles = (result as { profiles?: Profile[] } | undefined)?.profiles;
            if (!profiles) {
                // Fail-open: everyone stays zeroed, but re-arm the one-shot so
                // the GAME_IN_PROGRESS call actually retries (the flag used to
                // stay set on the CUSTOM_GAME_SETUP failure, permanently
                // locking every human out of their tier-locked classes).
                this.fetched = false;
                return;
            }
            for (const human of humans) {
                for (const profile of profiles) {
                    if (profile.steamId !== human.steamId) continue;
                    this.profiles.set(human.playerId, profile);
                    const unlocks: Record<string, 1> = {};
                    for (const heroName of profile.unlockedClasses) unlocks[heroName] = 1;
                    CustomNetTables.SetTableValue("archer_wars_progress", tostring(human.playerId), {
                        steamId: profile.steamId,
                        tier: profile.tier,
                        lifetimeKills: profile.lifetimeKills,
                        wins: profile.wins,
                        unlocks,
                    });
                }
            }
            print(`[PROG] profiles loaded for ${humans.length} player(s)`);
        });
    }

    /** Server-side unlock gate consulted by ClassSelect before any swap. */
    public isUnlockedFor(playerId: PlayerID, heroName: string): boolean {
        if (TIER_LOCKED_HEROES[heroName] === undefined) return true; // not tier-locked
        const profile = this.profiles.get(playerId);
        if (!profile) return false; // no profile (backend down / bot) => locked
        return profile.unlockedClasses.indexOf(heroName) !== -1;
    }

    public reportMatch(): void {
        if (this.reported) return;
        this.reported = true;

        const humans = this.seatedHumans();
        const isTestMode = IsInToolsMode() || e2eEnabled();
        if (humans.length === 0) return;

        const winnerPlayer = this.score.winner;
        const players = humans.map(h => ({
            steamId: h.steamId,
            name: PlayerResource.GetPlayerName(h.playerId),
            kills: this.score.getKills(h.playerId),
            won: winnerPlayer === h.playerId,
        }));

        const matchIdRaw = tostring(GameRules.Script_GetMatchID());
        const matchId = matchIdRaw !== "0" ? matchIdRaw : `local-${GetSystemTimeMS()}-${RandomInt(1000, 9999)}`;

        postJson("/report", { matchId, isTestMode, humanCount: humans.length, players }, result => {
            const results = (result as { results?: { steamId: string; killsDelta: number; lifetimeKills: number; tier: string; tierUp: boolean }[] } | undefined)?.results;
            if (!results) return;
            for (const human of humans) {
                for (const r of results) {
                    if (r.steamId !== human.steamId) continue;
                    const next = nextTierProgress(r.lifetimeKills);
                    CustomNetTables.SetTableValue("archer_wars_progress_result", tostring(human.playerId), {
                        killsDelta: r.killsDelta,
                        lifetimeKills: r.lifetimeKills,
                        tier: r.tier,
                        tierUp: r.tierUp ? 1 : 0,
                        nextTierName: next ? next.next : "",
                        nextTierAt: next ? next.atKills : 0,
                    });
                }
            }
            print(`[PROG] match reported (${players.length} player(s), test=${isTestMode})`);
        });
    }
}
