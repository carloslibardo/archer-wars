import { ScoreTracker } from "../lib/score";
import { computeCatchupXpForAll } from "../lib/comebackXp";

const CATCHUP_TICK_SECONDS = 10;
// 10-slot FFA (see GameMode.ts's FFA_TEAMS) — max player index is 9. Kept as a
// literal rather than a dota-lua-types constant since the exact constant name
// (DOTA_MAX_PLAYERS vs DOTA_MAX_TEAM_PLAYERS vs similar) isn't verified here —
// see PLAN2-BUILD-TODO.md.
const MAX_PLAYER_SLOTS = 10;

/**
 * Comeback economy — dossier/design spec: "no gold lost on death" (already
 * true by default: this codebase never deducts gold on death) plus "passive
 * experience gain for players who are behind." This system periodically
 * grants trailing players bonus XP via `lib/comebackXp.ts`'s pure curve.
 */
export class Comeback {
    private timerName?: string;

    constructor(private readonly score: ScoreTracker) {}

    start(): void {
        this.timerName = Timers.CreateTimer(CATCHUP_TICK_SECONDS, () => this.tick());
    }

    stop(): void {
        if (this.timerName) Timers.RemoveTimer(this.timerName);
    }

    private tick(): number {
        const killsByPlayer = new Map<number, number>();
        for (let playerId = 0; playerId < MAX_PLAYER_SLOTS; playerId++) {
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            killsByPlayer.set(playerId, this.score.getKills(playerId));
        }

        const bonuses = computeCatchupXpForAll(killsByPlayer);
        for (const [playerId, xp] of bonuses) {
            // Safe: `playerId` keys of `bonuses` are a subset of `killsByPlayer`'s
            // keys, which were only populated above for ids that already passed
            // `PlayerResource.IsValidPlayerID`. `computeCatchupXpForAll` stays
            // framework-agnostic (plain `number` keys) so it's testable in
            // isolation from the engine's `PlayerID` type.
            const hero = PlayerResource.GetSelectedHeroEntity(playerId as PlayerID);
            if (hero && !hero.IsNull()) {
                // applyBotDifficultyScaling=false (no bots in FFA); incrementTotal=true
                // (catch-up XP should count toward total-earned-XP stats); cloneCount=0
                // (no illusion/clone multiplier applies to a real hero).
                hero.AddExperience(xp, ModifyXpReason.CATCH_UP, false, true, 0);
            }
        }

        return CATCHUP_TICK_SECONDS;
    }
}
