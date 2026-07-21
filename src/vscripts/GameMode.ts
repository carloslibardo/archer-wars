import { reloadable } from "./lib/tstl-utils";
import { ScoreTracker } from "./lib/score";
import { ALL_PURCHASABLE_ITEMS } from "./lib/itemCatalog";
import { HeroPick, ALLOWED_ARCHER_HEROES, TIER_LOCKED_HERO_LIST } from "./systems/heroPick";
import { ClassSelect } from "./systems/classSelect";
import { Progression } from "./systems/progression";
import { ShopZone } from "./systems/shopZone";
import { ShopPurchaseGuard } from "./systems/shopPurchaseGuard";
import { ShopPurchase } from "./systems/shopPurchase";
import { Comeback } from "./systems/comeback";
import { AutoLevel } from "./systems/autoLevel";
import { handleDeathDrops } from "./systems/deathDrops";
import { E2EBots, e2eEnabled, e2eKillTarget } from "./systems/e2eBots";
import { DifficultyChat } from "./systems/difficultyChat";
import { BotSelect } from "./systems/botSelect";
import { SpawnPositions } from "./systems/spawnPositions";
import { VmDiag } from "./systems/vmDiag";
import { MapBounds } from "./systems/mapBounds";
import { ARENA } from "./lib/arenaManifest";
import { parseGoldCommand } from "./lib/goldCommand";
import { PROJECTILE_BY_ELEMENT, VICTIM_FX } from "./lib/elementalVisuals";
import { heroForPlayer } from "./lib/heroResolve";
import { resolveKillCredit } from "./lib/killCredit";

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
// Tier-class variants MUST be imported here, after their base abilities —
// importing them from inside a base ability module creates a Lua require
// cycle ("loop or previous error loading module"), which kills the whole
// addon_game_mode load (stock team-select lobby, no game mode). Seen live
// in smoke 7, 2026-07-05.
import "./abilities/variants";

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
// Passive weapons_armor / artifact proc items — behaviourless item_lua classes
// whose effects are resolved centrally in lib/arrowHitPipeline.ts.
import "./items/item_reinforced_bow";
import "./items/item_lifesteal_mask";
import "./items/item_marksmans_luck";
import "./items/item_marksmans_luck_2";
import "./items/item_marksmans_luck_3";
import "./items/item_dual_arrows";
import "./items/item_mana_siphon";
import "./items/item_astral_compass";
import "./items/item_phoenix_shortbow";
import "./items/item_jotnar_warbow";
import "./items/item_raiju_longbow";
import "./items/item_elemental_bow";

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
const RESPAWN_SECONDS = 5;
// Explicit kill reward (design: in-match leveling doc). No passive gold and no
// death-loss in this mode, so the shop economy + hero leveling are funded here
// rather than relying on Dota's implicit, untuned default hero bounty.
const KILL_BOUNTY_GOLD = 150;
const KILL_BOUNTY_XP = 160;
/** Bounded retries for the tools-only hover-item seeding timer (5s apart). */
const HOVER_ITEM_MAX_RETRIES = 10;
const FFA_TEAMS = [
    DotaTeam.GOODGUYS, DotaTeam.BADGUYS,
    DotaTeam.CUSTOM_1, DotaTeam.CUSTOM_2, DotaTeam.CUSTOM_3, DotaTeam.CUSTOM_4,
    DotaTeam.CUSTOM_5, DotaTeam.CUSTOM_6, DotaTeam.CUSTOM_7, DotaTeam.CUSTOM_8,
];

@reloadable
export class GameMode {
    // In tools + e2e mode the win threshold can be lowered via convar to keep
    // headless smoke runs bounded while still exercising the real win path.
    private score = new ScoreTracker(e2eKillTarget(KILLS_TO_WIN));
    private comeback = new Comeback(this.score);
    private shopZone = new ShopZone(undefined, undefined, FFA_TEAMS);
    private shopPurchaseGuard = new ShopPurchaseGuard(this.shopZone);
    private shopPurchase = new ShopPurchase(this.shopZone);
    // field order matters: score exists before progression, progression before classSelect
    private progression = new Progression(this.score);
    private classSelect = new ClassSelect(this.progression);
    private autoLevel = new AutoLevel();
    // Hard movement leash at the arena edge (2026-07-08 playtest: players
    // camped the void past the rim). See systems/mapBounds.ts.
    private mapBounds = new MapBounds();
    private e2eBots = new E2EBots(this.classSelect, this.shopZone, this.shopPurchase, FFA_TEAMS);

    public static Precache(this: void, context: CScriptPrecacheContext) {
        // All paths verified to load in the headless smoke. The original
        // clinkz/wisp particles (searing_arrows, burning_army_explode,
        // overcharge_end) are stale in current Dota — replaced here with
        // proven-loading stand-ins (mirana arrow for projectiles, Lina Light
        // Strike Array for the detonate burst). Bespoke themed particles are a
        // design-fresh polish pass (see docs/superpowers/plans).
        PrecacheResource("particle", "particles/units/heroes/hero_windrunner/windrunner_spell_powershot.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_mirana/mirana_spell_arrow.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_drow/drow_frost_arrow.vpcf", context);
        PrecacheResource("particle", "particles/units/heroes/hero_lina/lina_spell_light_strike_array.vpcf", context);
        // Spec 004 elemental visuals: per-bow arrow projectiles + victim status
        // FX. Un-precached particles from non-roster heroes render NOTHING as a
        // projectile (runs 20260713T014504Z/020223Z: skywrath + puck orbs both
        // invisible while lina/zeus happened to load) — precache every one.
        for (const element of ["fire", "frost", "lightning", "fused"] as const) {
            PrecacheResource("particle", PROJECTILE_BY_ELEMENT[element], context);
        }
        PrecacheResource("particle", VICTIM_FX.fire.effect, context);
        PrecacheResource("particle", VICTIM_FX.frost.effect, context);
        PrecacheResource("particle", VICTIM_FX.lightning.effect, context);
        PrecacheResource("particle", "particles/status_fx/status_effect_frost.vpcf", context);
        // Hook/grapple rope + its end-of-pull stun overhead FX
        // (abilities/archer_hook.ts, abilities/hookTravelRope.ts,
        // modifiers/modifier_grapple_stun.ts).
        PrecacheResource("particle", "particles/units/heroes/hero_pudge/pudge_meathook.vpcf", context);
        PrecacheResource("particle", "particles/generic_gameplay/generic_stunned.vpcf", context);
        // Frost element's on-hit ice burst (lib/arrowHitPipeline.ts#applyElementalEffect).
        PrecacheResource("particle", "particles/units/heroes/hero_crystalmaiden/maiden_crystal_nova_explosion.vpcf", context);
        // Shop-zone ground ring marker (systems/shopZone.ts#ensureMarker).
        PrecacheResource("particle", "particles/ui_mouseactions/range_display.vpcf", context);
        // Shop centrepiece unit spawned at runtime (systems/shopZone.ts#ensureStructure).
        // Precaching the unit pulls in its Model; belt-and-suspenders the model too.
        PrecacheUnitByNameSync("npc_archer_shop", context);
        // Runtime-spawned ability units (items/item_archer_ward.ts,
        // abilities/archer_scout_bird.ts).
        PrecacheUnitByNameSync("npc_archer_ward", context);
        PrecacheUnitByNameSync("npc_archer_scout_bird", context);
        PrecacheResource("model", "models/props_structures/tower_good.vmdl", context);

        // Custom heroes are never the map's forced hero, so the engine won't
        // precache them on its own — an un-precached hero makes
        // ReplaceHeroWith/CreateHeroForPlayer fail with "unit ... is invalid"
        // (smoke 8, 2026-07-05: 11 class locks, 0 heroes spawned).
        for (const hero of ALLOWED_ARCHER_HEROES) {
            PrecacheUnitByNameSync(hero, context);
        }
        for (const hero of TIER_LOCKED_HERO_LIST) {
            PrecacheUnitByNameSync(hero, context);
        }
    }

    public static Activate(this: void) {
        // Register e2e convars before constructing GameMode — the score field
        // initializer reads `archer_wars_e2e_kills` via e2eKillTarget().
        Convars.RegisterConvar("archer_wars_e2e", "0", "Engage the headless e2e bot harness (tools only)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_kills", "0", "e2e win-threshold override (0 = real KILLS_TO_WIN)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_engine_drive", "0", "e2e: drive seated bots via the real BotEngine instead of the homing loop (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_skills", "0", "e2e: run the all-class all-skill cast exerciser instead of the match loop (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_quality", "0", "e2e: run the publish quality gate (ability+item effect sweep, then a full match) instead of the match loop (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_demo", "0", "e2e: cinematic quality-gate run — camera follows each cast + dwell between steps for a watchable recording (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_director", "0", "e2e: roaming director camera follows the hottest fight for a watchable match recording (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_follow", "", "e2e: director follows the alive bot whose BASE hero name matches (e.g. npc_dota_hero_drow_ranger for Shadow); empty = roam", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_diffmix", "0", "e2e: mixed per-bot difficulty showcase — Shadow/Drow unfair, foes spread 2 easy/3 med/2 hard/2 unfair (0 = uniform)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_star", "0", "e2e: star-POV recording — player 0's hero forced to Drow, bot-piloted at unfair with a hidden combat edge, foes capped at hard (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_showcase", "0", "e2e: labelled per-class skill showcase — camera on the caster + on-screen class/ability/hotkey caption for every ability (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_e2e_hoveritems", "0", "e2e: grant player 0 a vanilla + custom item for the hover-tooltip sweep (0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_validation", "0", "e2e: validation recording mode — all-7 classes + gold stipend + coverage ledger (tools only, 0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_fill_bots", "1", "Fill empty FFA slots with bots in real matches (1 = on)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_bot_difficulty", "1", "Bot difficulty: 0 easy, 1 medium, 2 hard, 3 unfair", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_bot_count", "-1", "Host-chosen bot count (-1 = fill all empty FFA slots, 0 = none)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_bot_diag", "0", "Verbose per-bot FSM transition logs (tools only, 0 = off)", ConVarFlags.NONE);
        Convars.RegisterConvar("archer_wars_vm_diag", "0", "VM-only: dump every hero ability slot + probe all soundevents (tools only, 0 = off)", ConVarFlags.NONE);
        // When the addon activates, create a new instance of this GameMode class.
        GameRules.Addon = new GameMode();
    }

    constructor() {
        this.configure();

        // Register event listeners for dota engine events
        ListenToGameEvent("game_rules_state_change", () => this.OnStateChange(), undefined);

        // Post-spawn safety net: guarantees only archer heroes are playable
        // no matter how a hero appeared. The actual class choice happens
        // in-game via `this.classSelect` (War3-legacy flow, see configure()).
        new HeroPick();

        // Fixed per-team spawn slots on the arena ring. Without this, the 8
        // custom FFA teams have no Hammer spawn points and every hero on them
        // spawns at world origin — the shop zone (2026-07-05 playtest: all 9
        // bots piled at map center for the whole match).
        new SpawnPositions(FFA_TEAMS);

        // Host pre-horn "-difficulty easy|medium|hard|unfair" all-chat command
        // sets the bot difficulty convar the BotEngine reads when it seats bots.
        new DifficultyChat();

        // Host pre-horn bot-selection panel (fill / count / difficulty). Writes
        // the convars e2eBots reads at GAME_IN_PROGRESS and mirrors the live
        // config into the archer_wars_bot_config net table so the panel can
        // reflect server state. The RegisterListener closures keep the instance
        // alive (same fire-and-forget pattern as DifficultyChat); publish the
        // initial row now so a late-loading HUD still finds the current config.
        const botSelect = new BotSelect();
        botSelect.publishConfig();

        // VM-only introspection (inert unless `archer_wars_vm_diag 1`): answers
        // the two questions the dev Mac cannot — which stock talent slots each
        // base hero still carries, and whether our soundevent names resolve.
        new VmDiag();
    }

    private configure(): void {
        for (const team of FFA_TEAMS) {
            GameRules.SetCustomGameTeamMaxPlayers(team, 1); // 10 teams x 1 = FFA
        }
        // War3-legacy onboarding (original Archer Wars): NO Dota hero-selection
        // grid. Everyone is force-spawned as the default archer and the match
        // starts immediately; the class choice happens in-game via the
        // Panorama class-select overlay (`systems/classSelect.ts` +
        // `panorama/classSelect.ts`), which swaps the hero on pick.
        GameRules.SetHeroSelectionTime(0);
        GameRules.SetStrategyTime(0);
        GameRules.SetShowcaseTime(0);
        GameRules.SetPreGameTime(5);
        GameRules.SetGoldTickTime(999); // no passive gold — comeback XP is granted separately (systems/comeback.ts)
        const mode = GameRules.GetGameModeEntity();
        // Skip the stock hero grid entirely — everyone spawns as the default
        // archer and re-classes in-game through ClassSelect.
        //
        // IMPORTANT: this must be a BASE hero name. A custom-named hero
        // ("npc_dota_hero_windrunner_custom") silently fails to resolve: the
        // grid appears anyway (unclickable, 30s vestigial timer) and the engine
        // random-assigns a stock hero at timeout (seen live 2026-07-05: Carlos
        // got Invoker). Every class now OVERRIDES a base hero in place
        // (npc_heroes_custom.txt), so base windrunner IS the Assault archer —
        // forcing it skips the grid AND lands the player on a real archer with
        // no post-spawn swap. ClassSelect re-classes to other base heroes later.
        mode.SetCustomGameForceHero("npc_dota_hero_windrunner");
        mode.SetFixedRespawnTime(RESPAWN_SECONDS);
        mode.SetAnnouncerDisabled(true);
        mode.SetBuybackEnabled(false);
        mode.SetDaynightCycleDisabled(true);
        // dossier: "no gold lost on death" — GetGoldTickTime(999) above already
        // suppresses passive gold ticks; SetLoseGoldOnDeath is the other half
        // (Dota's default death-gold-loss uses a percentage of current gold,
        // vs. XP, which we don't want here).
        mode.SetLoseGoldOnDeath(false);
        // Native item store (scripts/shops.txt lists the 19 custom items):
        // universal shop mode delivers purchases straight to the inventory
        // anywhere on the map — this arena has no fountain/home shop trigger,
        // so without it every native-store purchase would strand in the stash.
        // The "buy only inside a gold ring" rule stays enforced server-side by
        // ShopPurchaseGuard (refund + remove outside ShopZone).
        GameRules.SetUseUniversalShopMode(true);
        ListenToGameEvent("entity_killed", event => this.onEntityKilled(event), undefined);
        ListenToGameEvent("player_chat", event => this.onPlayerChat(event), undefined);
        this.publishShopCatalog();
        // The EFFECTIVE win threshold, so the HUD stops hardcoding "20" — which
        // lied on every e2e run, where `archer_wars_e2e_kills` lowers it.
        // Panorama files load as plain scripts and cannot import the constant.
        CustomNetTables.SetTableValue("archer_wars_rules", "match", {
            killsToWin: e2eKillTarget(KILLS_TO_WIN),
        });
    }

    // Dev/playtest convenience: typing "-gold" (optionally "-gold 50000") in
    // chat grants that player gold so shop items can be tested without grinding
    // kills. Repeatable. Frictionless testing only — harmless in a private
    // custom lobby (no ranked/economy to protect).
    private onPlayerChat(event: { playerid: PlayerID; text: string }): void {
        const amount = parseGoldCommand(event.text);
        if (amount === undefined) return;
        PlayerResource.ModifyGold(event.playerid, amount, true, ModifyGoldReason.UNSPECIFIED);
        print(`[GOLD] granted ${amount} to player ${event.playerid}`);
    }

    // Mirrors `lib/itemCatalog.ts#ALL_PURCHASABLE_ITEMS` (the 19 catalog items
    // plus the Marksman's Luck upgrade tiers) into a net table once at game
    // start so the Panorama shop panel (design spec Phase 8) has a single
    // source of truth for names/costs instead of hand-duplicating the list.
    private publishShopCatalog(): void {
        for (const item of ALL_PURCHASABLE_ITEMS) {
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
            // Load cross-match profiles early (behind a guard) so the loading
            // overlay can show lifetime stats before gameplay starts. If no
            // human is seated yet, this no-ops and the GAME_IN_PROGRESS call
            // below retries.
            this.progression.fetchProfiles();

            // War3-legacy flow: no team-select screen either. FFA teams are 10
            // single-slot teams (configure()), so there is nothing meaningful
            // to choose — finish setup quickly and let the engine auto-assign
            // everyone (players saw a vestigial Radiant/Dire picker before).
            //
            // Seat e2e fake clients HERE, before hero-selection, so
            // SetCustomGameForceHero assigns each one a hero the normal way —
            // fake clients seated after selection are rejected by
            // CreateHeroForPlayer ("bogus player id") and end up heroless.
            // Real-match arena fill seats at the horn instead (e2eBots.startFill
            // — AddBotPlayerWithEntityScript creates the hero itself, and the
            // host's bot-panel choices are final by then).
            this.e2eBots.seatEarly();
            Timers.CreateTimer(IsInToolsMode() ? 3 : 5, () => {
                GameRules.FinishCustomGameSetup();
            });
        }

        // Start game once pregame hits
        if (state === GameState.PRE_GAME) {
            Timers.CreateTimer(0.2, () => this.StartGame());
        }

        // Once the match is live: e2e harness in headless smokes, otherwise
        // War3-style bot fill for real lobbies with empty slots.
        if (state === GameState.GAME_IN_PROGRESS) {
            this.progression.fetchProfiles();
            this.e2eBots.start();
            this.e2eBots.startFill();
            // Hover-tooltip forensics (2026-07-08 R8 "hover shows nothing"):
            // seed the LOCAL human's inventory with one VANILLA item and one
            // custom item so the VM hover sweep can tell "all native tooltips
            // dead" apart from "only our custom data breaks them". Tools-only
            // convar; inert in real matches.
            if (IsInToolsMode() && Convars.GetInt("archer_wars_e2e_hoveritems") === 1) {
                let hoverItemRetries = HOVER_ITEM_MAX_RETRIES;
                Timers.CreateTimer(30, () => {
                    // heroForPlayer: player 0 is force-spawned/re-classed, so
                    // the SELECTED accessor can be nil forever — and the retry
                    // is bounded so a genuinely heroless run stops re-arming
                    // this timer for the rest of the match.
                    const hero = heroForPlayer(0 as PlayerID);
                    if (!hero || hero.IsNull()) {
                        hoverItemRetries -= 1;
                        if (hoverItemRetries <= 0) {
                            print("[HOVERITEMS] gave up: no hero for player 0");
                            return undefined;
                        }
                        return 5;
                    }
                    hero.AddItemByName("item_blink");
                    hero.AddItemByName("item_dual_arrows");
                    print("[HOVERITEMS] granted item_blink + item_dual_arrows to player 0");
                    return undefined;
                });
            }
        }
        if (state === GameState.POST_GAME) {
            this.progression.reportMatch();
        }
    }

    private StartGame(): void {
        print("Game starting!");
        // Perma-day for ALL matches (War3 Archer Wars is a daylight arena):
        // the day/night cycle made night rounds near-black for players
        // (2026-07-05 playtest screenshot at 4:01 game time) and blinded the
        // fog-honest bot perception — night vision radii are a fraction of
        // day, so 9 bots roamed 4 minutes with 0 kills. e2e sets the same
        // clamp for its recordings; doubling up is harmless.
        Timers.CreateTimer(0, () => {
            GameRules.SetTimeOfDay(0.5);
            return 60;
        });
        // Clamp every player's camera to the arena (2026-07-07 playtest: "map
        // looks infinite") — bounds from the single-source arena manifest.
        // Nil-guarded: the global is missing from dota-lua-types 4.38.2 (see
        // lib/engineExtras.d.ts); if an engine build lacks it too, the
        // Panorama-side clamp loop (panorama/cameraClamp.ts) still holds.
        if (SetCameraBoundsForPlayers !== undefined) {
            const ids: PlayerID[] = [];
            for (let i = 0; i < 24; i++) {
                if (PlayerResource.IsValidPlayerID(i as PlayerID)) ids.push(i as PlayerID);
            }
            const b = ARENA.cameraBound; // symmetric box; Phase 3 non-square -> split bx/by
            SetCameraBoundsForPlayers(ids, Vector(-b, -b, 0), Vector(b, b, 0));
        }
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
        // No self-kill credit, and nothing at all once the match is decided:
        // ScoreTracker refuses to score post-win and reports total 0, which
        // used to be written straight over the killer's score net-table row
        // (wiping the final scoreboard) while the bounty was still paid.
        // The WINNING kill itself still runs — the winner is set BY it.
        const { credit } = resolveKillCredit({
            attackerOwner: owner,
            victimOwner: killed.GetPlayerOwnerID(),
            alreadyWon: this.score.winner !== undefined,
        });
        if (!credit || owner === undefined) return; // owner check also narrows the type for TS

        // Fund the shop economy + hero leveling explicitly (see KILL_BOUNTY_* /
        // in-match leveling design). XP drives the auto-level system; gold the shop.
        PlayerResource.ModifyGold(owner, KILL_BOUNTY_GOLD, true, ModifyGoldReason.UNSPECIFIED);
        if (attacker?.IsRealHero()) {
            attacker.AddExperience(KILL_BOUNTY_XP, ModifyXpReason.HERO_KILL, false, true, 0);
        }

        const { total, hasWon } = this.score.recordKill(owner);
        CustomNetTables.SetTableValue("archer_wars_score", tostring(owner), { kills: total });
        if (e2eEnabled()) {
            print(`[E2E] kill credited: player ${owner} -> ${total} kill(s)`);
        }
        if (hasWon && attacker) {
            GameRules.SetGameWinner(attacker.GetTeam());
            if (e2eEnabled()) {
                print(`[E2E] WIN player ${owner} team ${attacker.GetTeam()} reached ${total} kills`);
            }
        }
    }
}
