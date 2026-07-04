import { reloadable } from "./lib/tstl-utils";
import { ScoreTracker } from "./lib/score";
import "./abilities/archer_arrow";

declare global {
    interface CDOTAGameRules {
        Addon: GameMode;
    }
}

const KILLS_TO_WIN = 20;
const FORCED_HERO = "npc_dota_hero_drow_ranger_custom";
const RESPAWN_SECONDS = 3;
const FFA_TEAMS = [
    DotaTeam.GOODGUYS, DotaTeam.BADGUYS,
    DotaTeam.CUSTOM_1, DotaTeam.CUSTOM_2, DotaTeam.CUSTOM_3, DotaTeam.CUSTOM_4,
    DotaTeam.CUSTOM_5, DotaTeam.CUSTOM_6, DotaTeam.CUSTOM_7, DotaTeam.CUSTOM_8,
];

@reloadable
export class GameMode {
    private score = new ScoreTracker(KILLS_TO_WIN);

    public static Precache(this: void, context: CScriptPrecacheContext) {
        PrecacheResource("particle", "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf", context);
    }

    public static Activate(this: void) {
        // When the addon activates, create a new instance of this GameMode class.
        GameRules.Addon = new GameMode();
    }

    constructor() {
        this.configure();

        // Register event listeners for dota engine events
        ListenToGameEvent("game_rules_state_change", () => this.OnStateChange(), undefined);
    }

    private configure(): void {
        for (const team of FFA_TEAMS) {
            GameRules.SetCustomGameTeamMaxPlayers(team, 1); // 10 teams x 1 = FFA
        }
        GameRules.SetHeroSelectionTime(10);
        GameRules.SetStrategyTime(0);
        GameRules.SetShowcaseTime(0);
        GameRules.SetPreGameTime(5);
        GameRules.SetGoldTickTime(999); // no passive gold in core loop
        const mode = GameRules.GetGameModeEntity();
        mode.SetCustomGameForceHero(FORCED_HERO);
        mode.SetFixedRespawnTime(RESPAWN_SECONDS);
        mode.SetAnnouncerDisabled(true);
        mode.SetBuybackEnabled(false);
        mode.SetDaynightCycleDisabled(true);
        ListenToGameEvent("entity_killed", event => this.onEntityKilled(event), undefined);
    }

    public OnStateChange(): void {
        const state = GameRules.State_Get();

        if (state === GameState.CUSTOM_GAME_SETUP) {
            // Automatically skip setup in tools so smoke tests can boot unattended
            if (IsInToolsMode()) {
                Timers.CreateTimer(3, () => {
                    GameRules.FinishCustomGameSetup();
                });
            }
        }

        // Start game once pregame hits
        if (state === GameState.PRE_GAME) {
            Timers.CreateTimer(0.2, () => this.StartGame());
        }
    }

    private StartGame(): void {
        print("Game starting!");
    }

    // Called on script_reload
    public Reload() {
        print("Script reloaded!");
    }

    private onEntityKilled(event: EntityKilledEvent): void {
        const killed = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
        if (!killed || !killed.IsRealHero()) return;
        const attacker = EntIndexToHScript(event.entindex_attacker) as CDOTA_BaseNPC | undefined;
        const owner = attacker?.GetPlayerOwnerID();
        if (owner === undefined || owner === -1 || owner === killed.GetPlayerOwnerID()) return; // no self-kill credit
        const { total, hasWon } = this.score.recordKill(owner);
        CustomNetTables.SetTableValue("archer_wars_score", tostring(owner), { kills: total });
        if (hasWon && attacker) {
            GameRules.SetGameWinner(attacker.GetTeam());
        }
    }
}
