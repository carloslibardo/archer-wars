import { reloadable } from "./lib/tstl-utils";
import { ScoreTracker } from "./lib/score";
import { SHOP_ITEMS } from "./lib/itemCatalog";
import { HeroPick } from "./systems/heroPick";
import { ShopZone } from "./systems/shopZone";
import { ShopPurchaseGuard } from "./systems/shopPurchaseGuard";
import { ShopPurchase } from "./systems/shopPurchase";
import { Comeback } from "./systems/comeback";
import { handleDeathDrops } from "./systems/deathDrops";

// Abilities (imported for side-effect registration — TSTL only emits files
// that are transitively reachable from the entry point).
import "./abilities/archer_arrow";
import "./abilities/archer_locate";
import "./abilities/archer_fade";
import "./abilities/archer_spread_shot";
import "./abilities/archer_sniper_shot";
import "./abilities/archer_hook";
import "./abilities/archer_explosive_arrow";
import "./abilities/archer_detonate";
import "./abilities/archer_scout_bird";
import "./abilities/archer_holy_arrow";
import "./abilities/archer_grapple_volley";

// Items
import "./items/item_archer_ward";
import "./items/item_swap_gem";
import "./items/item_sacrificial_gem";
import "./items/item_burst_gem";
import "./items/item_pull_gem";
import "./items/item_vision_gem";
import "./items/item_elven_boots";
import "./items/item_welling_boots";
import "./items/item_enchanted_boots";
import "./items/item_eagle_eye";

// Modifiers not already pulled in transitively by an ability/item above.
import "./modifiers/modifier_burning_arrow";
import "./modifiers/modifier_frost_arrow";
import "./modifiers/modifier_lightning_arrow";

declare global {
    interface CDOTAGameRules {
        Addon: GameMode;
    }
}

const KILLS_TO_WIN = 20;
const RESPAWN_SECONDS = 3;
const FFA_TEAMS = [
    DotaTeam.GOODGUYS, DotaTeam.BADGUYS,
    DotaTeam.CUSTOM_1, DotaTeam.CUSTOM_2, DotaTeam.CUSTOM_3, DotaTeam.CUSTOM_4,
    DotaTeam.CUSTOM_5, DotaTeam.CUSTOM_6, DotaTeam.CUSTOM_7, DotaTeam.CUSTOM_8,
];

@reloadable
export class GameMode {
    private score = new ScoreTracker(KILLS_TO_WIN);
    private comeback = new Comeback(this.score);
    private shopZone = new ShopZone();
    private shopPurchaseGuard = new ShopPurchaseGuard(this.shopZone);
    private shopPurchase = new ShopPurchase(this.shopZone);

    public static Precache(this: void, context: CScriptPrecacheContext) {
        PrecacheResource("particle", "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_drow/drow_frost_arrow.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_clinkz/clinkz_arrow.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_clinkz/clinkz_burning_army_explode.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_wisp/wisp_overcharge_end.vpcf", context);
    }

    public static Activate(this: void) {
        // When the addon activates, create a new instance of this GameMode class.
        GameRules.Addon = new GameMode();
    }

    constructor() {
        this.configure();

        // Register event listeners for dota engine events
        ListenToGameEvent("game_rules_state_change", () => this.OnStateChange(), undefined);

        // 4-archer pick (design spec §1) replaces the Plan 1 forced-single-hero flow.
        new HeroPick();
    }

    private configure(): void {
        for (const team of FFA_TEAMS) {
            GameRules.SetCustomGameTeamMaxPlayers(team, 1); // 10 teams x 1 = FFA
        }
        GameRules.SetHeroSelectionTime(20); // player now picks among 4 archers, not auto-assigned
        GameRules.SetStrategyTime(0);
        GameRules.SetShowcaseTime(0);
        GameRules.SetPreGameTime(5);
        GameRules.SetGoldTickTime(999); // no passive gold — comeback XP is granted separately (systems/comeback.ts)
        const mode = GameRules.GetGameModeEntity();
        mode.SetFixedRespawnTime(RESPAWN_SECONDS);
        mode.SetAnnouncerDisabled(true);
        mode.SetBuybackEnabled(false);
        mode.SetDaynightCycleDisabled(true);
        // dossier: "no gold lost on death" — GetGoldTickTime(999) above already
        // suppresses passive gold ticks; SetLoseGoldOnDeath is the other half
        // (Dota's default death-gold-loss uses a percentage of current gold,
        // vs. XP, which we don't want here). Name/signature unverified by a
        // real compile — see PLAN2-BUILD-TODO.md.
        mode.SetLoseGoldOnDeath(false);
        ListenToGameEvent("entity_killed", event => this.onEntityKilled(event), undefined);
        this.publishShopCatalog();
    }

    // Mirrors `lib/itemCatalog.ts#SHOP_ITEMS` into a net table once at game
    // start so the Panorama shop panel (design spec Phase 8) has a single
    // source of truth for names/costs instead of hand-duplicating the list.
    private publishShopCatalog(): void {
        for (const item of SHOP_ITEMS) {
            CustomNetTables.SetTableValue("archer_wars_shop_catalog", item.internalName, {
                displayName: item.displayName,
                tab: item.tab,
                cost: item.cost,
                recipeCost: item.recipeCost,
                notes: item.notes,
            });
        }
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
        this.comeback.start();
    }

    // Called on script_reload
    public Reload() {
        print("Script reloaded!");
    }

    private onEntityKilled(event: EntityKilledEvent): void {
        const killed = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
        if (!killed || !killed.IsRealHero()) return;

        handleDeathDrops(killed);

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
