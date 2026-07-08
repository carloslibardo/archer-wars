/**
 * Bot harness with two entry points sharing one driver:
 *
 *  - e2e mode (`start()`): tools-only + `archer_wars_e2e` convar. Fills the
 *    lobby and lets the full spawn -> arrow -> kill -> score -> respawn -> win
 *    loop run unattended inside a headless smoke test.
 *
 *  - fill mode (`startFill()`): real matches. War3-style arena fill — when the
 *    lobby has empty FFA teams (and `archer_wars_fill_bots` is enabled,
 *    default on) bots populate them so a solo/duo lobby still gets a live
 *    arena. Seated at the horn via GameRules.AddBotPlayerWithEntityScript —
 *    the cheat-free API — because `dota_create_fake_clients` is cheat-gated:
 *    fine in tools mode (sv_cheats on) but silently ignored on retail clients
 *    (verified live 2026-07-05: "seating fill bots" logged, zero FakeClient
 *    joins, engine started with 0 agents). Bots never earn ranked stats (they
 *    are fake clients — the progression report only collects humans) and a
 *    1-human match is unranked by the backend gate anyway.
 *
 * The think loop ONLY ever drives fake clients — human heroes are never
 * order-driven, in either mode.
 *
 * Convars:
 *   archer_wars_e2e        1 to engage the e2e harness (default 0, tools only)
 *   archer_wars_e2e_kills  win threshold override for bounded smoke runs
 *                          (default 0 = use the real KILLS_TO_WIN)
 *   archer_wars_fill_bots  1 (default) to fill empty slots with bots in real
 *                          matches; 0 disables
 */
import { ARENA, rampEntryPoints, rampTopPoints } from "../lib/arenaManifest";
import { heroForPlayer } from "../lib/heroResolve";
import { pickAvailable } from "../lib/pickAvailable";
import { ClassSelect } from "./classSelect";
import type { ShopPurchase } from "./shopPurchase";
import { ShopZone } from "./shopZone";
import { SkillsExercise } from "./skillsExercise";
import { QualityGate } from "./qualityGate/qualityGate";
import { BotEngine } from "../bots/botEngine";
import { DifficultyParams, E2E_SMOKE_PROFILE } from "../bots/difficulty";
import { ALLOWED_ARCHER_HEROES, TIER_LOCKED_HERO_LIST } from "./heroPick";

const MAX_PLAYER_SLOTS = 24;
const SEARCH_RADIUS = 6000;

export function e2eEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e") ?? 0) > 0;
}

function fillBotsEnabled(): boolean {
    // Default ON when the convar is missing (process-less contexts) — the
    // convar exists to switch fill OFF, so absence must not disable it.
    const value = Convars.GetInt("archer_wars_fill_bots");
    return value === undefined || value > 0;
}

/**
 * Opt-in (default OFF): drive the e2e-seated fake clients through the REAL
 * BotEngine (startFill's driveWithEngine path) instead of the simple e2e
 * homing loop (E2EBots.think). Lets the headless smoke exercise the production
 * bot path — the one a real lobby uses — which the default smoke never touches
 * (start() vs startFill() divergence, the 2026-07-06 "bots idle" blind spot).
 * Off by default so the proven, bounded e2e win loop stays the normal smoke.
 * Engage with `+archer_wars_e2e_engine_drive 1` on the tools launch.
 */
function engineDriveEnabled(): boolean {
    return (Convars.GetInt("archer_wars_e2e_engine_drive") ?? 0) > 0;
}

/**
 * Opt-in (default OFF): instead of playing the match, assign one bot per
 * class (all 7, tier gates bypassed) and run the SkillsExercise cast-by-cast
 * PASS/FAIL sweep over every ability and active item. Combat loops stay off
 * so the recording shows each cast in isolation. `+archer_wars_e2e_skills 1`.
 */
function skillsExerciseEnabled(): boolean {
    return (Convars.GetInt("archer_wars_e2e_skills") ?? 0) > 0;
}

/**
 * Opt-in (default OFF): the publish quality gate — same all-7-classes seating
 * as the skills exercise, but instead of the cast-release sweep it runs
 * QualityGate's ability-effect sweep, shop buy+effect sweep, and full match
 * phase (systems/qualityGate/qualityGate.ts). Mutually exclusive with plain
 * `archer_wars_e2e_skills`; when both are set the quality gate wins (it's the
 * strict superset). `+archer_wars_e2e_quality 1`.
 */
function qualityGateEnabled(): boolean {
    return (Convars.GetInt("archer_wars_e2e_quality") ?? 0) > 0;
}

/**
 * Host-chosen bot count from `archer_wars_bot_count` (set pre-horn by the
 * bot-selection panel / systems/botSelect.ts). `-1` (default, or missing
 * convar) means "fill every empty FFA slot" — the legacy behaviour. `0` means
 * seat no bots; `N` means seat exactly N.
 */
function chosenBotCount(): number {
    const value = Convars.GetInt("archer_wars_bot_count");
    return value === undefined ? -1 : value;
}

/** Real win threshold unless a smaller smoke override is set via convar. */
export function e2eKillTarget(fallback: number): number {
    if (!e2eEnabled()) return fallback;
    const override = Convars.GetInt("archer_wars_e2e_kills") ?? 0;
    return override > 0 ? override : fallback;
}

export class E2EBots {
    private seated = false;
    private started = false;
    // PlayerIDs of the bots startFill() seated — the exact set to class +
    // drive. Empty in e2e mode, where botsToDrive falls back to scanning for
    // the console-seated fake clients.
    private fillBotIds: PlayerID[] = [];

    constructor(
        private readonly classSelect: ClassSelect,
        private readonly shopZone: ShopZone,
        // Needed only by the quality-gate path (buys go through the real
        // handler, not a faked client event — see QualityGate.dispatchBuy).
        private readonly shopPurchase: ShopPurchase,
        // The 10 single-slot FFA teams (GameMode.ts FFA_TEAMS). Injected
        // because the ambient DotaTeam enum can't live in a vitest-covered
        // module (see lib/pickAvailable.ts) and GameMode already imports us.
        private readonly ffaTeams: readonly DotaTeam[],
    ) {}

    /**
     * e2e-only: seat fake clients EARLY — during CUSTOM_GAME_SETUP, before
     * hero selection. This timing is essential: SetCustomGameForceHero only
     * assigns a hero to players that are present when hero-selection runs.
     * Fake clients seated later (at GAME_IN_PROGRESS) never get a hero —
     * CreateHeroForPlayer on them is rejected by the engine ("PR:SetSelectedHero
     * called with bogus player id N, ignoring", verified live 2026-07-05),
     * leaving the driver with 0 archers for the whole match. Seating during
     * setup routes every bot through the normal force-hero path instead.
     *
     * Uses `dota_create_fake_clients`, NOT `dota_bot_populate`: the latter
     * spins up Dota's lane-bot AI + nav pathing, which hard-crashes the tools
     * client in this laneless 10-team FFA map (process exits mid-frame at
     * GAME_IN_PROGRESS, no Lua traceback). Fake clients skip all bot AI; our
     * own driver moves them once the match is live.
     *
     * Real-match fill does NOT seat here: `dota_create_fake_clients` is
     * cheat-gated and silently ignored on retail clients — startFill() seats
     * via AddBotPlayerWithEntityScript instead, which needs neither cheats
     * nor early timing (it creates the hero itself).
     */
    public seatEarly(): void {
        if (this.seated || !e2eEnabled()) return;
        this.seated = true;
        print("[E2E] seating fake clients during setup");
        SendToServerConsole("dota_create_fake_clients");
    }

    /**
     * e2e driver (GAME_IN_PROGRESS). Bots already carry force-hero'd heroes
     * from seatEarly(); here we auto-pick a class for each fake client, then
     * drive the simple homing loop — the VM-verified path that reliably
     * reaches a win in the headless smoke without engaging any engine bot AI.
     */
    public start(): void {
        if (this.started || !e2eEnabled()) return;
        this.started = true;
        print("[E2E] harness engaged — driving bots");
        // Perma-day: e2e runs feed recorded smokes and terrain screenshot
        // spikes; a night-phase match captures as near-black frames.
        Timers.CreateTimer(0, () => {
            GameRules.SetTimeOfDay(0.5);
            return 60;
        });
        // Dismiss the desktop client's class-select overlay in EVERY e2e path
        // (combat drive AND skills sweep) — the full-screen modal otherwise
        // swallows the HUD/shop hover sweep that proves tooltips render
        // (2026-07-08: dismiss was only wired into the skillsExercise branch,
        // so the combat smoke's overlay never lifted and every hover shot
        // caught the modal). Retry across the first ~12s: start() can run
        // before the desktop client is a valid seated player, and the panorama
        // overlay reads the durable archer_wars_class net-table on its 0.25s
        // poll, so a single successful write lifts it for good.
        for (const t of [2, 5, 8, 12]) {
            Timers.CreateTimer(t, () => this.classSelect.dismissOverlayForHumansForTest());
        }
        if (qualityGateEnabled()) {
            if (skillsExerciseEnabled()) {
                print("[QGATE] both archer_wars_e2e_skills and archer_wars_e2e_quality set — quality gate takes precedence");
            }
            // Same all-7-classes seating as the skills sweep, then the full
            // ability+item+match certification instead of the plain cast
            // exerciser. Same settle beat before building the plan.
            Timers.CreateTimer(1, () => this.assignAllClassesForSkills());
            Timers.CreateTimer(8, () => new QualityGate(this.botsToDrive(), this.shopZone, this.shopPurchase).start());
            Timers.CreateTimer(3, () => this.logTerrainProfile());
            return;
        }
        if (skillsExerciseEnabled()) {
            // Skills sweep replaces the match: deterministic classes covering
            // all 7 kits, no combat driver, then the cast-by-cast exerciser.
            // Class swaps run through async precache (ClassSelect), so give
            // the roster a beat to settle before building the cast queue.
            Timers.CreateTimer(1, () => this.assignAllClassesForSkills());
            Timers.CreateTimer(8, () => new SkillsExercise(this.botsToDrive()).start());
            Timers.CreateTimer(3, () => this.logTerrainProfile());
            return;
        }
        Timers.CreateTimer(1, () => this.assignClasses());
        Timers.CreateTimer(2, () => {
            // Opt-in: exercise the REAL BotEngine path in the smoke. The e2e
            // fake clients ARE fake clients (dota_create_fake_clients), so
            // botsToDrive()'s scan finds them and the engine drives them with
            // the aggressive smoke profile for a bounded win. Runs once —
            // driveWithEngine installs its own think timers — so return nothing
            // (a re-scheduling return would spawn a second engine each tick).
            if (engineDriveEnabled()) {
                this.driveWithEngine(E2E_SMOKE_PROFILE);
                return undefined;
            }
            return this.think();
        });
        Timers.CreateTimer(3, () => this.logTerrainProfile());
    }

    /**
     * Positive terrain evidence for smoke logs: sample ground height along
     * +X at the arena.json landmark radii. A flat map prints a constant
     * height; the generated terrain map prints the plateau(320) / field(128)
     * / moat bed(-80) / rim(600) profile. Smoke scripts grep [E2E][TERRAIN].
     */
    private logTerrainProfile(): void {
        print(`[E2E][TERRAIN] map=${GetMapName()}`);
        // Map v2 landmark radii along +X (ramp 0's flat gate): plateau top
        // (<=1600), field ring beyond the plateau, the moat band (2400..3000, dry
        // bridge on this on-ramp axis), the flat field ring out to rim.inner
        // (4300), and 3800 as a clean flat-field sample the smoke gate anchors on.
        for (const r of [0, 800, 1600, 2200, 2700, 3800, 4200]) {
            const h = GetGroundHeight(Vector(r, 0, 0), undefined);
            print(`[E2E][TERRAIN] r=${r} h=${h}`);
        }
        // Raised-geometry proof: +X crosses ramp 0's flat gate, so sample the
        // rim wall OFF-ramp (angle 180°, mid wall band rim.inner..outer = 4300..
        // 4500 → 4400). Flat map ⇒ ~field.z.
        const wallH = GetGroundHeight(Vector(-4400, 0, 0), undefined);
        print(`[E2E][TERRAIN] wall h=${wallH}`);
        // Mount-top proof: mount 2's flat top (the west shop perch) sits at
        // z=384. Off the +X axis, so a distinct line the flat-field probes skip.
        const mountH = GetGroundHeight(Vector(3423.8, 1112.5, 0), undefined);
        print(`[E2E][TERRAIN] mount top (3423.8, 1112.5) h=${mountH}`);
        // Traversability proof: GridNav must route from the spawn ring across
        // the moat bridge and through the wall-ring gate onto the court. A
        // map whose ramps only clear water (wall unbroken) fails this —
        // exactly the "shop unreachable" playtest regression.
        const canPath = GridNav.CanFindPath(
            Vector(ARENA.spawnRadius, 0, 0),
            Vector(ARENA.center[0], ARENA.center[1], 0),
        );
        print(`[E2E][TERRAIN] path field->center = ${canPath}`);
        // Per-ramp gate: CanFindPath alone detours through any working ramp
        // and hides a broken one, so compare each ramp's entry->top path
        // LENGTH against its direct span — a detour via a neighbor ramp adds
        // at least a fifth of the moat circumference (~2900u), far past 2×.
        const entries = rampEntryPoints();
        const tops = rampTopPoints();
        const direct = ARENA.moat.outer - ARENA.plateau.radius;
        let rampsOk = true;
        for (let i = 0; i < entries.length; i++) {
            const len = GridNav.FindPathLength(
                Vector(entries[i].x, entries[i].y, 0),
                Vector(tops[i].x, tops[i].y, 0),
            );
            const ok = len >= 0 && len <= direct * 2;
            if (!ok) rampsOk = false;
            print(`[E2E][TERRAIN] ramp ${i} pathlen = ${math.floor(len)} (direct ${direct})`);
        }
        print(`[E2E][TERRAIN] ramps ok = ${rampsOk}`);
        // Segment isolation (diagnostic, not gated): which layer blocks —
        // the moat crossing (bridge), the cliff climb, or open water? All on
        // ramp 0's +X axis except the water probe (half-segment offset).
        const halfSeg = math.pi / ARENA.ramps.count;
        const segs: Array<[string, number, number, number, number]> = [
            ["bridge 2900->2450 on-ramp", 2900, 0, 2450, 0],
            ["climb 1900->1500 on-ramp", 1900, 0, 1500, 0],
            ["water 2900->2450 off-ramp",
                2900 * math.cos(halfSeg), 2900 * math.sin(halfSeg),
                2450 * math.cos(halfSeg), 2450 * math.sin(halfSeg)],
            ["field arc 2900 quarter-turn", 2900, 0, 0, 2900],
        ];
        for (const [label, x0, y0, x1, y1] of segs) {
            const len = GridNav.FindPathLength(Vector(x0, y0, 0), Vector(x1, y1, 0));
            print(`[E2E][TERRAIN] seg ${label} pathlen = ${math.floor(len)}`);
        }
    }

    /**
     * Real-match arena fill (War3 style), engaged at GAME_IN_PROGRESS. Seats
     * bots via GameRules.AddBotPlayerWithEntityScript — the cheat-free API
     * that creates the bot player AND its hero in one call — then drives them
     * with the real BotEngine (difficulty-aware FSM + dodge + kits).
     *
     * Seating at the horn (not during setup) means the host's bot-setup panel
     * choices are already final, so exactly the chosen number of bots exist —
     * the old dota_create_fake_clients flow seated every empty slot before
     * the panel could cap it (surplus bots idled at spawn), and was silently
     * cheat-gated off on retail clients anyway. Idempotent with start() —
     * e2e takes precedence.
     */
    public startFill(): void {
        if (this.started) return;
        if (e2eEnabled()) return; // start() owns e2e runs
        if (!fillBotsEnabled()) return;

        const usedTeams: DotaTeam[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            usedTeams.push(PlayerResource.GetTeam(playerId));
        }
        const teams = pickAvailable(this.ffaTeams, usedTeams, chosenBotCount());
        if (teams.length === 0) {
            print("[BOTS] no arena fill (bot count 0 or no empty FFA team)");
            return;
        }
        this.started = true;
        for (let i = 0; i < teams.length; i++) {
            // Base hero only — assignClasses swaps it a second later through
            // the same ReplaceHeroWith path humans use, so class kits, tier
            // gates and the heroPick safety net all apply identically.
            const hero = GameRules.AddBotPlayerWithEntityScript(
                "npc_dota_hero_windrunner",
                `Archer Bot ${i + 1}`,
                teams[i],
                "",
                false,
            );
            if (hero) {
                this.fillBotIds.push(hero.GetPlayerOwnerID());
            } else {
                print(`[BOTS] AddBotPlayerWithEntityScript returned nothing for team ${teams[i]}`);
            }
        }
        print(`[BOTS] seated ${this.fillBotIds.length}/${teams.length} arena-fill bot(s)`);
        if (this.fillBotIds.length === 0) return;
        Timers.CreateTimer(1, () => this.assignClasses());
        Timers.CreateTimer(2, () => this.driveWithEngine());
    }

    /**
     * PlayerIDs to class + drive. Fill mode returns the exact players it
     * seated; the e2e harness discovers its console-seated fake clients by
     * scanning. Humans are never included — the think / engine loops never
     * drive a human hero.
     */
    private botsToDrive(): PlayerID[] {
        if (this.fillBotIds.length > 0) return this.fillBotIds;
        const ids: PlayerID[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue; // never drive humans
            ids.push(playerId);
        }
        return ids;
    }

    /**
     * Real-match driver: one BotEngine agent per seated bot. `profileOverride`
     * is unset for real fill (difficulty comes from the convar) and set to the
     * aggressive smoke profile when the e2e harness opts into engine-drive.
     */
    private driveWithEngine(profileOverride?: DifficultyParams): void {
        const roster = this.botsToDrive();
        print(`[BotEngine] fill driver engaging ${roster.length} seated bot(s)`);
        const engine = new BotEngine(this.shopZone, profileOverride);
        for (const playerId of roster) {
            engine.addBot(playerId);
        }
        engine.start();
    }

    /**
     * Skills mode: one bot per class, all 7 kits covered in a fixed order
     * (base 4 then tier-locked 3, gates bypassed — tools-only). Extra bots
     * wrap around the roster so every seat still gets a class.
     */
    private assignAllClassesForSkills(): void {
        const classes: readonly string[] = [...ALLOWED_ARCHER_HEROES, ...TIER_LOCKED_HERO_LIST];
        const bots = this.botsToDrive();
        for (let i = 0; i < bots.length; i++) {
            this.classSelect.forcePickForTest(bots[i], classes[i % classes.length]);
        }
        print(`[SKILLS] classes force-assigned: ${math.min(bots.length, classes.length)}/${classes.length} kits covered`);
    }

    private assignClasses(): void {
        // Only the fake clients we intend to keep (botsToDrive) get a class;
        // humans pick their own via the overlay. In fill mode this caps the
        // auto-picks at the host-chosen count so surplus slots are not driven.
        for (const playerId of this.botsToDrive()) {
            this.classSelect.autoPickRandom(playerId);
        }
        print("[BOTS] classes auto-assigned");
    }

    private think(): number {
        const heroes = this.aliveBotHeroes();
        if (e2eEnabled()) print(`[E2E] driving ${heroes.length} archer(s)`);
        for (const hero of heroes) {
            const enemy = this.nearestEnemy(hero);
            if (!enemy) continue;
            // Heroes carry DOTA_UNIT_CAP_NO_ATTACK (all damage is ability
            // damage), so attack orders are rejected — chase with a plain
            // move so the arrow casts below happen at ever-closer range.
            hero.MoveToPosition(enemy.GetAbsOrigin());
            // Exercise the real skillshot code path when it is off cooldown.
            const arrow = hero.FindAbilityByName("archer_arrow");
            if (arrow && arrow.IsFullyCastable()) {
                hero.CastAbilityOnPosition(enemy.GetAbsOrigin(), arrow, hero.GetPlayerOwnerID());
            }
        }
        return 1; // re-drive every second
    }

    /** Alive heroes owned by FAKE CLIENTS only — never drive a human's hero. */
    private aliveBotHeroes(): CDOTA_BaseNPC_Hero[] {
        const heroes: CDOTA_BaseNPC_Hero[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue;
            // heroForPlayer, NOT GetSelectedHeroEntity: bots get their hero from
            // CreateHeroForPlayer (assigned, not selected) — see lib/heroResolve.
            const hero = heroForPlayer(playerId);
            if (hero && hero.IsAlive()) heroes.push(hero);
        }
        return heroes;
    }

    private nearestEnemy(hero: CDOTA_BaseNPC): CDOTA_BaseNPC | undefined {
        const found = FindUnitsInRadius(
            hero.GetTeamNumber(),
            hero.GetAbsOrigin(),
            undefined,
            SEARCH_RADIUS,
            UnitTargetTeam.ENEMY,
            UnitTargetType.HERO,
            UnitTargetFlags.NONE,
            FindOrder.CLOSEST,
            false,
        );
        for (const unit of found) {
            if (unit.IsAlive() && unit.GetPlayerOwnerID() !== hero.GetPlayerOwnerID()) return unit;
        }
        return undefined;
    }
}
