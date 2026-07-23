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
 * order-driven, in either mode. ONE tools-only exception: star-POV mode
 * (`archer_wars_e2e_star`) pilots the recording host's own hero (player 0)
 * so the recorded video is a true first-person-HUD POV (spec 2026-07-14 v2).
 *
 * Convars:
 *   archer_wars_e2e        1 to engage the e2e harness (default 0, tools only)
 *   archer_wars_e2e_kills  win threshold override for bounded smoke runs
 *                          (default 0 = use the real KILLS_TO_WIN)
 *   archer_wars_fill_bots  1 (default) to fill empty slots with bots in real
 *                          matches; 0 disables
 */
import { ARENA } from "../lib/arenaManifest";
import { heroForPlayer } from "../lib/heroResolve";
import { pickAvailable } from "../lib/pickAvailable";
import { ClassSelect } from "./classSelect";
import type { ShopPurchase } from "./shopPurchase";
import { ShopZone } from "./shopZone";
import { SkillsExercise } from "./skillsExercise";
import { SkillShowcase } from "./skillShowcase";
import { ItemShowcase } from "./itemShowcase";
import { QualityGate } from "./qualityGate/qualityGate";
import { BotEngine } from "../bots/botEngine";
import { MatchDirector } from "./matchDirector";
import { DifficultyParams, showcaseTierForBot, starTierForBot } from "../bots/difficulty";
import { ALLOWED_ARCHER_HEROES, TIER_LOCKED_HERO_LIST } from "./heroPick";
import { STIPEND_TICK_SECONDS, grantStipend, validationEnabled } from "./validationMode";
import { validationLedger } from "./validationLedger";
import { MAX_PLAYER_SLOTS } from "../lib/playerSlots";

const SEARCH_RADIUS = 6000;
/** Distinct classes to drive in the showcase — one bot per class (all 42 cells). */
const SHOWCASE_CLASS_COUNT = 7;
/**
 * How often the engine-teardown watcher checks for match end. Coarse on
 * purpose: it only needs to release timers/listeners some seconds after the
 * winner is declared, and the post-game screen is the only thing still running.
 */
const ENGINE_TEARDOWN_POLL_SECONDS = 5;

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

/** Shadow class = Drow (base hero name, OAA override — see systems/heroPick.ts). */
const SHADOW_HERO = ALLOWED_ARCHER_HEROES[2];

/**
 * Showcase recording (spec 2026-07-14): mixed per-bot difficulty so ONE match
 * visibly contains every tier. Off by default; engage with
 * `+archer_wars_e2e_diffmix 1`.
 */
function diffmixEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_diffmix") ?? 0) > 0;
}

/**
 * Map each seated bot to its showcase difficulty. The Drow (Shadow) bot plays
 * `unfair`; every other bot draws from the foe spread by add-order. Keyed on the
 * live `GetUnitName()` — classes are already swapped by assignClassesForDrive
 * (Timer(1)) before driveWithEngine (Timer(2)) runs, so the hero names are final.
 */
function buildDiffmixMap(roster: readonly PlayerID[]): Map<PlayerID, DifficultyParams> {
    const map = new Map<PlayerID, DifficultyParams>();
    let foeIndex = 0;
    for (const playerId of roster) {
        const hero = heroForPlayer(playerId);
        const isShadow = hero !== undefined && hero.GetUnitName() === SHADOW_HERO;
        map.set(playerId, showcaseTierForBot(isShadow, foeIndex));
        if (!isShadow) foeIndex++;
    }
    return map;
}

/**
 * Star-POV recording (spec 2026-07-14 v2): player 0's OWN hero is the star —
 * forced to Drow, bot-piloted at unfair, foes capped at hard. Engage with
 * `+archer_wars_e2e_star 1`. Takes precedence over diffmix when both are on.
 */
function starEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_star") ?? 0) > 0;
}

/**
 * Map each driven seat to its star-mode difficulty. Keyed on the SEAT (player
 * 0 = the star), not the hero name — the validation round-robin can seat a
 * second Drow elsewhere, and only the recorded seat gets the unfair tier.
 */
function buildStarMap(roster: readonly PlayerID[]): Map<PlayerID, DifficultyParams> {
    const map = new Map<PlayerID, DifficultyParams>();
    let foeIndex = 0;
    for (const playerId of roster) {
        const isStar = playerId === 0;
        map.set(playerId, starTierForBot(isStar, foeIndex));
        if (!isStar) foeIndex++;
    }
    return map;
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
 * Opt-in (default OFF): the labelled skill showcase — same all-7-classes
 * seating as the skills exercise, then SkillShowcase walks every ability of
 * every class with the camera on the CASTER and a large on-screen
 * class/ability/hotkey caption, so the recording is a watchable per-class
 * proof (systems/skillShowcase.ts). Replaces the match. Highest precedence
 * among the e2e modes. `+archer_wars_e2e_showcase 1`.
 */
function showcaseEnabled(): boolean {
    return (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0;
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
    /**
     * The bot driver started by driveWithEngine(), kept so the terminal path
     * can release it. BotEngine self-halts once GameRules reaches POST_GAME,
     * but only on the next fire of a timer it still owns — stopping it here
     * drops the entity_hurt subscription and clears the roster deterministically
     * at match end instead of leaning on that guard.
     */
    private engine: BotEngine | undefined;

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
        if (showcaseEnabled()) {
            // Labelled per-class showcase: seat all 7 classes, then drive exactly
            // one bot per class (slice to SHOWCASE_CLASS_COUNT so wrap-around
            // seats don't duplicate a class and inflate the 42-cell coverage).
            // No combat driver + no match — the showcase owns the recording and
            // its own camera (archer_wars_showcase net table).
            Timers.CreateTimer(1, () => this.assignAllClassesForSkills());
            Timers.CreateTimer(8, () => {
                const roster = this.botsToDrive().slice(0, SHOWCASE_CLASS_COUNT);
                // The recording HOST (player 0) owns a hero from spawn
                // (GameMode.configure force-heroes every player). Use it as the
                // demo VICTIM for the skill pass (framed, takes the hook on
                // camera) and as the item pass CARRIER (its inventory/ability
                // bar renders natively for the recording client — the fix for
                // the "item slots blank" review; a bot carrier's bar is hidden
                // and forcing it hung the engine). Bots are the casters / arrow
                // victims. Falls back gracefully if the host has no hero.
                const demoPid = 0 as PlayerID;
                new SkillShowcase(roster, demoPid, () =>
                    new ItemShowcase(demoPid, roster, this.shopPurchase).start(),
                ).start();
            });
            Timers.CreateTimer(3, () => this.logTerrainProfile());
            return;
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
        Timers.CreateTimer(1, () => this.assignClassesForDrive());
        Timers.CreateTimer(2, () => {
            // Opt-in: exercise the REAL BotEngine path in the smoke. The e2e
            // fake clients ARE fake clients (dota_create_fake_clients), so
            // botsToDrive()'s scan finds them and the engine drives them. NO
            // profile override — driveWithEngine() then resolves the profile from
            // `archer_wars_bot_difficulty` (BotEngine ctor), so a recording
            // launched with `+archer_wars_bot_difficulty 3` runs full kits +
            // full shopping + item actives instead of the thin kitTier-1
            // no-shop smoke profile (which only ever showed Q-tier casts and no
            // items). Runs once — driveWithEngine installs its own think timers —
            // so return nothing (a re-scheduling return would spawn a second
            // engine each tick).
            if (engineDriveEnabled()) {
                this.driveWithEngine();
                return undefined;
            }
            return this.think();
        });
        Timers.CreateTimer(3, () => this.logTerrainProfile());
        Timers.CreateTimer(6, () => this.trackCenterApproach());
        Timers.CreateTimer(7, () => this.probeWalkToCenter());
    }

    /**
     * Ground-truth traversability probe (the definitive ring <-> shop test).
     *
     * This exists because the terrain gate's `GridNav.CanFindPath` verdict is
     * NOT trustworthy on this map: the same smoke that logged nine driven
     * archers crossing the field and an `[E2E] WIN` also read
     * `path field->center = false` for every spoke, in a run that failed to
     * load `scripts/nav_hulls.vdata_c` (confirmed ERROR_FILEOPEN). CanFindPath
     * answering "no route" is a pathfinder-declines-the-query artifact, not
     * proof the field is walled. Actual unit movement uses the GridNav tile
     * grid directly and is the real answer.
     *
     * Method: spawn probe units AT THE CENTER (the open shop area — always
     * clear, unlike the +X spawn ring which lands in a sealed tree pocket, the
     * artifact that made the first version of this probe read a false stall)
     * and drive each OUTWARD to a ring target. Connectivity is symmetric, so
     * center->ring crossing proves ring->center. Three angles map the inner
     * ruin ring: 0deg and 72deg sit on inner-ring ruins (worst case), 36deg is
     * an open gap between them. Max radius reached per angle tells the story:
     *   maxR past the inner ring (1800) and outer ring (~3400) => NOT a wall.
     *   maxR stalling at ~1800 on every angle => a real closed ring.
     *
     * NEUTRALS team so the FFA archers (which target enemy heroes) ignore the
     * probes. Emits `[E2E][TERRAIN] walk-out angle=<deg> maxR=<r>
     * crossedInner=<bool> crossedOuter=<bool>` per angle, then a single
     * `[E2E][TERRAIN] ring-crossable = <bool>` the smoke gate reads as truth.
     */
    private probeWalkToCenter(): void {
        const INNER_RING = 1800;
        // The claim under test is that the INNER ruin ring (r=1800) is a closed
        // wall sealing the central shop. Heroes were already observed crossing
        // the outer zone (spawn 3800 -> 2777 while homing), so the crux is
        // whether a unit can get from the open center out PAST the inner ring.
        // Target open mid-field between the rings (clear of the inner ring at
        // 1800, the outer ruin ring ~3400, and the hillock band 3256-3650).
        const targetR = 2600;
        // "Crossed the inner ring" = reached well beyond 1800 with margin.
        const CROSSED = INNER_RING + 300; // 2100
        const angle: number[] = [0, 36, 72];
        const results: Record<number, number> = {};
        let done = 0;
        const finish = (deg: number, maxR: number, suffix: string): void => {
            print(`[E2E][TERRAIN] walk-out angle=${deg} maxR=${math.floor(maxR)} crossedInner=${maxR > CROSSED}${suffix}`);
            results[deg] = maxR;
            done++;
            if (done >= angle.length) {
                const crossable = angle.some(a => (results[a] ?? 0) > CROSSED);
                print(`[E2E][TERRAIN] ring-crossable = ${crossable}`);
            }
        };
        for (const deg of angle) {
            const rad = (deg * math.pi) / 180;
            const spawnAt = GetGroundPosition(Vector(math.cos(rad) * 300, math.sin(rad) * 300, 0), undefined);
            const target = GetGroundPosition(
                Vector(math.cos(rad) * targetR, math.sin(rad) * targetR, 0),
                undefined,
            );
            const unit = CreateUnitByName(
                "npc_dota_creep_goodguys_melee",
                spawnAt,
                true,
                undefined,
                undefined,
                DotaTeam.NEUTRALS,
            );
            if (unit === undefined) {
                finish(deg, -1, " (spawn failed)");
                continue;
            }
            unit.SetControllableByPlayer(0 as PlayerID, true);
            const order = () =>
                ExecuteOrderFromTable({
                    UnitIndex: unit.entindex(),
                    OrderType: UnitOrder.MOVE_TO_POSITION,
                    Position: target,
                    Queue: false,
                });
            order();
            let maxR = 300;
            let ticks = 0;
            const MAX_TICKS = 40; // 40 * 0.5s = 20s outward budget
            Timers.CreateTimer(0.5, () => {
                if (unit.IsNull() || !unit.IsAlive()) {
                    finish(deg, maxR, " (unit gone)");
                    return undefined;
                }
                const p = unit.GetAbsOrigin();
                const r = (p.x ** 2 + p.y ** 2) ** 0.5;
                if (r > maxR) maxR = r;
                if (ticks % 4 === 3) order(); // keep nudging outward
                ticks++;
                if (maxR >= targetR - 100 || ticks >= MAX_TICKS) {
                    if (!unit.IsNull()) unit.RemoveSelf();
                    finish(deg, maxR, "");
                    return undefined;
                }
                return 0.5;
            });
        }
    }

    /**
     * Effect-level traversability evidence: how close any driven archer has
     * actually GOT to the arena center, sampled for the life of the run.
     *
     * This exists because `GridNav.CanFindPath` is not trustworthy on this map
     * — it answered `false` for every spoke in the 2026-07-20 smoke that also
     * logged nine driven archers and an `[E2E] WIN`, and the same run failed to
     * load `scripts/nav_hulls.vdata_c`. "The engine's pathfinder declined the
     * query" and "heroes cannot cross the field" are different claims, and only
     * the second one matters. Heroes spawn on the ring at `spawnRadius` (3800),
     * so a closest-approach far below that is heroes crossing open ground.
     */
    private trackCenterApproach(): void {
        const center = Vector(ARENA.center[0], ARENA.center[1], 0);
        let closest: number = ARENA.spawnRadius;

        Timers.CreateTimer(2, () => {
            for (const playerId of this.botsToDrive()) {
                // heroForPlayer, NOT GetSelectedHeroEntity — fake clients get
                // heroes ASSIGNED, so SelectedHeroEntity is nil for them.
                const hero = heroForPlayer(playerId);
                if (!hero || !hero.IsAlive()) continue;
                const at = hero.GetAbsOrigin();
                const dist = ((at.x - center.x) ** 2 + (at.y - center.y) ** 2) ** 0.5;
                if (dist < closest) {
                    closest = dist;
                    print(`[E2E][TERRAIN] closest-to-center=${Math.floor(closest)}`);
                }
            }
            return 2;
        });
    }

    /**
     * Positive terrain evidence for smoke logs: sample ground height along
     * +X at a few landmark radii, plus the rim wall band. The interior is
     * flat field everywhere inside the play box (Phase 3 flatten) — a
     * correctly built map prints a constant field height out to rim.inner
     * (4300), then rises through the rim(600) wall band. Smoke scripts grep
     * [E2E][TERRAIN].
     */
    private logTerrainProfile(): void {
        print(`[E2E][TERRAIN] map=${GetMapName()}`);
        // Flat-field samples out to just inside the box edge (rim.inner =
        // 4300), plus 4200 as a clean flat-field sample the smoke gate
        // anchors on.
        for (const r of [0, 800, 1600, 2200, 2700, 3800, 4200]) {
            const h = GetGroundHeight(Vector(r, 0, 0), undefined);
            print(`[E2E][TERRAIN] r=${r} h=${h}`);
        }
        // Raised-geometry proof: sample the rim wall band (rim.inner..outer =
        // 4300..4500 → 4400). A flat map with no rim wall reads ~field.z here.
        const wallH = GetGroundHeight(Vector(-4400, 0, 0), undefined);
        print(`[E2E][TERRAIN] wall h=${wallH}`);
        // Traversability proof: GridNav must route from the spawn ring to the
        // center across the (now fully open) field — the "shop unreachable"
        // playtest regression this originally guarded against.
        //
        // Both endpoints are snapped to the ground plane. The original probe
        // passed a literal z=0 while the field sits at z=128, and it reported
        // `false` on a map the bots were visibly crossing (2026-07-20 smoke:
        // `path field->center = false` in the same run that logged 9 driven
        // archers and an [E2E] WIN). Off-surface endpoints are the likeliest
        // reason GridNav refused the query, so give it real ground positions.
        //
        // It also probes all four cardinal spokes instead of only +X: spawns
        // ring the whole arena, so one traversable spoke never proved the
        // others. The aggregate line keeps the gate's original grep contract.
        const center = GetGroundPosition(Vector(ARENA.center[0], ARENA.center[1], 0), undefined);
        // Control query, to establish that CanFindPath can answer `true` AT ALL
        // on this map before any `false` from it is believed. Two points 100
        // units apart on open field are trivially connected; if even this reads
        // false the API is not reporting traversability here (the run also logs
        // `Failed loading resource "scripts/nav_hulls.vdata_c"`), and every
        // other CanFindPath line in this dump is meaningless.
        const nearA = GetGroundPosition(Vector(ARENA.center[0], ARENA.center[1], 0), undefined);
        const nearB = GetGroundPosition(Vector(ARENA.center[0] + 100, ARENA.center[1], 0), undefined);
        print(`[E2E][TERRAIN] path control 100u = ${GridNav.CanFindPath(nearA, nearB)}`);
        let allSpokesPath = true;
        for (const [dx, dy] of [
            [1, 0],
            [-1, 0],
            [0, 1],
            [0, -1],
        ]) {
            const from = GetGroundPosition(
                Vector(ARENA.spawnRadius * dx, ARENA.spawnRadius * dy, 0),
                undefined,
            );
            const ok = GridNav.CanFindPath(from, center);
            print(`[E2E][TERRAIN] path spoke dx=${dx} dy=${dy} = ${ok}`);
            if (!ok) allSpokesPath = false;
        }
        print(`[E2E][TERRAIN] path field->center = ${allSpokesPath}`);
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
                // A seated bot with no owner id (-1) would poison every
                // botsToDrive() consumer (class assignment, engine drive),
                // so drop it loudly instead of driving a bogus seat.
                const ownerId = hero.GetPlayerOwnerID();
                if (ownerId >= 0) {
                    this.fillBotIds.push(ownerId);
                } else {
                    print(`[BOTS] seated bot on team ${teams[i]} has no player owner (-1) — not driving it`);
                }
            } else {
                print(`[BOTS] AddBotPlayerWithEntityScript returned nothing for team ${teams[i]}`);
            }
        }
        print(`[BOTS] seated ${this.fillBotIds.length}/${teams.length} arena-fill bot(s)`);
        if (this.fillBotIds.length === 0) return;
        Timers.CreateTimer(1, () => this.assignClassesForDrive());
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
            // Never drive humans — with ONE tools-only exception: star-POV
            // mode pilots the recording host's own hero (player 0) so the
            // video is a true POV (spec 2026-07-14 v2).
            const isStarSeat = starEnabled() && playerId === 0;
            if (!PlayerResource.IsFakeClient(playerId) && !isStarSeat) continue;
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
        const validation = validationEnabled();
        const star = starEnabled();
        const perBotDifficulty = star ? buildStarMap(roster) : diffmixEnabled() ? buildDiffmixMap(roster) : undefined;
        print(
            `[BotEngine] fill driver engaging ${roster.length} seated bot(s)` +
                `${validation ? " [validation mode]" : ""}${star ? " [star]" : perBotDifficulty ? " [diffmix]" : ""}`,
        );
        // Real matches + validation both route bot buys through the shared shop
        // handler (authentic path + elemental-bow fusion). Validation also forces
        // the broad "validation" build order so one of every item family surfaces.
        const engine = new BotEngine(
            this.shopZone,
            profileOverride,
            this.shopPurchase,
            validation ? "validation" : undefined,
            // Validation forces locate onto an off-cooldown cadence so it surfaces
            // on video (difficulty 3's "hunting" gate rarely opens in a hot FFA).
            validation ? "offCooldown" : undefined,
            // Validation designates the first seated bot as bow-carrier so the
            // elemental-bow fusion (all 3 bows on one hero) surfaces on video.
            validation ? roster[0] : undefined,
            // Showcase recording: per-bot difficulty tiers (Shadow unfair, foes
            // spread) so ONE match contains every tier. Undefined in real play.
            perBotDifficulty,
        );
        for (const playerId of roster) {
            engine.addBot(playerId);
        }
        engine.start();
        this.engine = engine;
        this.watchForMatchEnd();
        // Own guard (tools mode + archer_wars_e2e_director) makes this a
        // no-op for every run that doesn't opt in, so constructing it
        // unconditionally on both drive paths (e2e engine-drive and real
        // arena-fill) is safe.
        new MatchDirector().start();
        if (validation) this.startValidationStipend(roster);
        // Star probe: position/level/gold every 10s. A frozen position across
        // ticks is the "spawned somewhere it can't path out of" tell that cost
        // the 2026-07-14 run (star idled in a sealed tree pocket all match).
        if (star) {
            Timers.CreateTimer(10, () => {
                const hero = heroForPlayer(0 as PlayerID);
                if (hero !== undefined && !hero.IsNull()) {
                    const p = hero.GetAbsOrigin();
                    print(
                        `[STAR] pos=(${math.floor(p.x)},${math.floor(p.y)}) alive=${hero.IsAlive()} ` +
                            `level=${hero.GetLevel()} gold=${PlayerResource.GetGold(0 as PlayerID)}`,
                    );
                }
                return 10;
            });
        }
    }

    /**
     * Terminal path for the engine-driven roster: once the match is over
     * (POST_GAME) there is nothing left to drive, so stop the engine and let
     * this watcher die with it. Cheap — one timer at ENGINE_TEARDOWN_POLL_SECONDS,
     * and it stops rescheduling as soon as it fires the teardown.
     */
    private watchForMatchEnd(): void {
        Timers.CreateTimer(ENGINE_TEARDOWN_POLL_SECONDS, () => {
            if (GameRules.State_Get() < GameState.POST_GAME) return ENGINE_TEARDOWN_POLL_SECONDS;
            this.stopEngine();
            return undefined;
        });
    }

    /** Releases the bot driver (timers + entity_hurt listener). Idempotent. */
    public stopEngine(): void {
        if (this.engine === undefined) return;
        this.engine.stop();
        this.engine = undefined;
    }

    /**
     * Validation recording only: grant every seated bot a bounded gold stipend
     * on a cadence so they cross every build-order tier within the recording
     * window (spec 001, Cause A: kill bounty 150g never funds the 600g first
     * item in a spread FFA). Gold ONLY — bots still buy through the real shop
     * path; no item is ever seeded. Stops once every bot hits STIPEND_CAP.
     */
    private startValidationStipend(roster: readonly PlayerID[]): void {
        const granted = new Map<PlayerID, number>();
        Timers.CreateTimer(0, () => {
            let anyRemaining = false;
            for (const playerId of roster) {
                const total = granted.get(playerId) ?? 0;
                const added = grantStipend(playerId, total);
                if (added > 0) {
                    granted.set(playerId, total + added);
                    anyRemaining = true;
                }
            }
            return anyRemaining ? STIPEND_TICK_SECONDS : undefined;
        });
    }

    /**
     * Class assignment for the engine-drive path. Validation mode covers ALL 7
     * classes deterministically (round-robin, tier gates bypassed — tools-only)
     * and arms the coverage ledger; real matches keep human-like random picks.
     */
    private assignClassesForDrive(): void {
        if (!validationEnabled()) {
            this.assignClasses();
            return;
        }
        validationLedger.arm();
        const classes: readonly string[] = [...ALLOWED_ARCHER_HEROES, ...TIER_LOCKED_HERO_LIST];
        const bots = this.botsToDrive();
        for (let i = 0; i < bots.length; i++) {
            // Star mode: the recorded seat (player 0) always plays Shadow/Drow;
            // the remaining seats keep the round-robin, so all 7 classes still
            // appear (a duplicate class elsewhere in the wrap is fine in FFA).
            const heroName = starEnabled() && bots[i] === 0 ? SHADOW_HERO : classes[i % classes.length];
            this.classSelect.forcePickForTest(bots[i], heroName);
            validationLedger.observeClass(bots[i], heroName, GameRules.GetGameTime());
        }
        print(`[VALIDATION] all-7 classes force-assigned across ${bots.length} bot(s)`);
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
