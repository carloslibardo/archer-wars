import { heroForPlayer } from "../lib/heroResolve";
import { ABILITY_KIND, type CastKind } from "./skillsExercise";
import { buildShowcasePlan, CLUTTER_MODIFIERS, SHOWCASE_DUEL_PAD, type ShowcaseKit, type ShowcaseStep } from "../lib/showcaseLabels";
import { ARENA } from "../lib/arenaManifest";

/**
 * Skill showcase (`archer_wars_e2e_showcase 1`, tools-only): walks each seated
 * class through EVERY ability in its bar, one cast at a time, framing the
 * camera on the CASTER and publishing a large class/ability/hotkey caption so a
 * screen-capture reads as a watchable, labelled per-class demo — the artifact
 * the 2026-07-10 review asked for (the quality gate proves effects in LOGS;
 * this proves them ON CAMERA).
 *
 * Camera + caption are published to the `archer_wars_showcase` net table and
 * acted on by src/panorama/showcaseLabel.ts (server SetCameraTarget can't move
 * the tools host camera — verified VM 2026-07-09, same lesson as matchDirector).
 * The look-at point is the CASTER's position, so the caster is centre-frame and
 * the victim (teleported to the side) reacts on the edge — the reverse of the
 * old qgate demo framing the reviewer rejected.
 *
 * Inert in normal play: start() no-ops unless tools mode + the convar are set.
 */

/** How long each cast is held on camera so the label reads + the effect settles. */
const SHOWCASE_DWELL_S = 2.4;
/** Delay after the queue starts before the first cast (spawn/lock settle). */
const CAST_LEAD_S = 0.6;
/** Victim is parked this far along +x from the caster; camera looks at the caster. */
const DUEL_OFFSET = 450;
const SHOWCASE_NET_TABLE = "archer_wars_showcase";
/**
 * Recording client (VM launches as host = player 0). The server-side
 * SetCameraTarget onto the acting hero is what actually moves the tools host
 * camera — the same call the quality-gate demo uses (verified following the
 * action on the VM 2026-07-09). The net-table publish below only drives the
 * on-screen LABEL; the client-side SetCameraPositionFromLateralLookAtPosition
 * route did NOT move the host camera in the 2026-07-11 showcase run (frames
 * stayed on empty field while labels cycled), so the camera is server-locked.
 */
const SHOWCASE_CAMERA_PLAYER = 0 as PlayerID;

/** Coverage summary the VM parser greps for. Pure — unit-tested. */
export function showcaseCoverageLine(shown: number, total: number): string {
    return `[SHOWCASE] COVERAGE shown=${shown}/${total}`;
}

/** Heartbeat line the spec-003 hang detector greps for. Pure — unit-tested. */
export function showcaseHeartbeatLine(gameTime: number): string {
    return `[SHOWCASE] HEARTBEAT t=${gameTime}`;
}

/** Print cadence; the parser flags a >15 s game-time gap (3 missed beats) as HANG. */
const HEARTBEAT_INTERVAL_S = 5;

let heartbeatActive = false;

/**
 * Spec 003 hang detector: prints `[SHOWCASE] HEARTBEAT t=<gameTime>` every 5 s
 * from showcase start until the final `[SHOWCASE] done` marker. A hung engine
 * (the f8de6bf freeze) leaves NO script error in the log — the parser detects
 * the hang purely from the heartbeat stream stopping / not advancing.
 */
export function startShowcaseHeartbeat(): void {
    if (heartbeatActive) return;
    heartbeatActive = true;
    Timers.CreateTimer(0, () => {
        if (!heartbeatActive) return undefined;
        print(showcaseHeartbeatLine(GameRules.GetGameTime()));
        return HEARTBEAT_INTERVAL_S;
    });
}

/** Stopped by whichever pass prints the final `[SHOWCASE] done` marker. */
export function stopShowcaseHeartbeat(): void {
    heartbeatActive = false;
}

export class SkillShowcase {
    private steps: ShowcaseStep[] = [];
    private shown = 0;
    private total = 0;

    /**
     * @param roster the bot casters (one per class) — the acting heroes.
     * @param victimPlayerId the recording HOST's own hero (player 0). It is
     *   parked in front of each caster as the demo target so directional
     *   effects (Shadow Hook W, Grapple Volley R, arrows) visibly LAND on a
     *   framed unit on camera. Using the host's own hero (owned from spawn)
     *   avoids the engine hang that a mid-game SetControllableByPlayer causes.
     *   Falls back to a roster hero if the host has none.
     * @param onComplete optional continuation (spec 002 US3): when set, the
     *   skill pass hands off instead of printing the final `[SHOWCASE] done`
     *   marker — the item showcase pass owns that marker so the recorder keeps
     *   rolling through both passes.
     */
    constructor(
        private readonly roster: PlayerID[],
        private readonly victimPlayerId: PlayerID,
        private readonly onComplete?: () => void,
    ) {}

    private showcaseEnabled(): boolean {
        return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0;
    }

    public start(): void {
        if (!this.showcaseEnabled()) return;
        const kits = this.buildKits();
        this.steps = buildShowcasePlan(kits);
        this.total = this.steps.length;
        print(`[SHOWCASE] begin — ${this.total} class×slot casts across ${kits.length} class(es)`);
        startShowcaseHeartbeat();
        Timers.CreateTimer(CAST_LEAD_S, () => this.tick());
    }

    /** Live ability bar per seated bot (mirrors SkillsExercise/QualityGate buildKits). */
    private buildKits(): ShowcaseKit[] {
        const kits: ShowcaseKit[] = [];
        for (const playerId of this.roster) {
            const hero = heroForPlayer(playerId);
            if (!hero || hero.IsNull()) continue;
            const abilities: string[] = [];
            for (let slot = 0; slot < 6; slot++) {
                const ability = hero.GetAbilityByIndex(slot);
                abilities.push(ability && !ability.IsNull() ? ability.GetAbilityName() : "generic_hidden");
            }
            kits.push({ heroName: hero.GetUnitName(), playerId, abilities });
        }
        return kits;
    }

    /** One cast per dwell: frame caster, publish label, cast at a live victim, advance. */
    private tick(): number | undefined {
        const step = this.steps.shift();
        if (!step) {
            // Release the camera lock so the recording client is free again.
            PlayerResource.SetCameraTarget(SHOWCASE_CAMERA_PLAYER, undefined);
            print(showcaseCoverageLine(this.shown, this.total));
            if (this.onComplete) {
                // Hand off to the item pass, which owns the final done marker.
                print("[SHOWCASE] skills done");
                this.onComplete();
            } else {
                print("[SHOWCASE] done");
                stopShowcaseHeartbeat();
            }
            return undefined;
        }
        this.perform(step);
        return SHOWCASE_DWELL_S;
    }

    private perform(step: ShowcaseStep): void {
        const playerId = step.playerId as PlayerID;
        const hero = heroForPlayer(playerId);
        if (!hero || hero.IsNull()) {
            print(`[SHOWCASE] SKIP ${step.label.className} ${step.abilityName}: no hero`);
            return;
        }
        // Keep the demonstrator alive + charged so every cast is legal.
        hero.SetHealth(hero.GetMaxHealth());
        hero.GiveMana(1000);
        const ability = hero.FindAbilityByName(step.abilityName);
        if (!ability || ability.IsNull()) {
            print(`[SHOWCASE] SKIP ${step.label.className} ${step.abilityName}: no ability handle`);
            return;
        }
        if (ability.GetLevel() < 1) ability.SetLevel(1);

        const kind: CastKind = ABILITY_KIND[step.abilityName] ?? "no_target";
        const victim = this.liveVictim(playerId);
        // Stage the two-shot on the shared duel pad for EVERY cast: park the
        // CASTER first (bots wander between casts and can end up behind the
        // centre-ring monument — run 20260712T184457Z hid SHADOW's Hook that
        // way), then the demo victim at +DUEL_OFFSET, and face the caster at
        // it. Directional casts (Shadow Hook W, Grapple Volley R, arrows) then
        // fire TOWARD the framed target and visibly land — the reviewer's
        // 2026-07-11 complaint ("no test literally uses W/R to show the hook
        // effect") was the hook flying off-frame with no victim to grab. Keep
        // the victim topped up so a hook/volley never kills it.
        const [ax, ay] = ARENA.center;
        const padX = ax + SHOWCASE_DUEL_PAD.x;
        const padY = ay + SHOWCASE_DUEL_PAD.y;
        FindClearSpaceForUnit(hero, GetGroundPosition(Vector(padX, padY, 0), hero), true);
        hero.Stop();
        if (victim) {
            victim.SetHealth(victim.GetMaxHealth());
            // Strip leftover showcase buffs (Locate ring, Fade, scout bird) so
            // the two-shot reads as a clean duel — the staging hygiene that
            // fixed the item pass (spec 002 run 1) applied to skills too.
            for (const m of CLUTTER_MODIFIERS) {
                if (hero.HasModifier(m)) hero.RemoveModifierByName(m);
                if (victim.HasModifier(m)) victim.RemoveModifierByName(m);
            }
            FindClearSpaceForUnit(victim, GetGroundPosition(Vector(padX + DUEL_OFFSET, padY, 0), victim), true);
            victim.Stop();
            hero.FaceTowards(victim.GetAbsOrigin());
        }

        // Camera on the CASTER: server-lock the host camera to the acting hero
        // (proven route) AND publish the caster point + caption to the net table
        // (drives the on-screen label). Done BEFORE the cast so the label is up
        // and the caster is centred when the animation plays.
        // NOTE: forcing the host to OWN/SELECT the bot (to render its ability
        // bar) HUNG the engine — see itemShowcase.ts. Reverted; the bot's bar is
        // a spectator-HUD limitation. Play it (`scripts/vm.sh play`) to see it.
        PlayerResource.SetCameraTarget(SHOWCASE_CAMERA_PLAYER, hero);
        const origin = hero.GetAbsOrigin();
        this.publish(origin.x, origin.y, step);

        if (kind === "no_target") {
            hero.CastAbilityNoTarget(ability, playerId);
        } else if (kind === "unit" && victim) {
            hero.CastAbilityOnTarget(victim, ability, playerId);
        } else {
            const at = victim ? victim.GetAbsOrigin() : ((hero.GetAbsOrigin() + RandomVector(400)) as Vector);
            hero.CastAbilityOnPosition(at, ability, playerId);
        }
        this.shown++;
        print(
            `[SHOWCASE] SHOWN ${hero.GetUnitName()} slot${step.slotIndex} ${step.abilityName} (${step.label.className} · ${step.label.abilityName} ${step.label.hotkey})`,
        );
    }

    private publish(x: number, y: number, step: ShowcaseStep): void {
        CustomNetTables.SetTableValue(SHOWCASE_NET_TABLE, "cast", {
            x,
            y,
            className: step.label.className,
            abilityName: step.label.abilityName,
            hotkey: step.label.hotkey,
            t: GameRules.GetGameTime(),
        });
    }

    /**
     * The demo target: the recording host's own hero (player 0), owned from
     * spawn so parking/facing it never triggers the mid-game control-steal
     * hang. Falls back to any other roster hero if the host has none (e.g. a
     * headless run with no seated human), so the pass still frames a victim.
     */
    private liveVictim(selfId: PlayerID): CDOTA_BaseNPC_Hero | undefined {
        const host = heroForPlayer(this.victimPlayerId);
        if (host && !host.IsNull() && this.victimPlayerId !== selfId) return host;
        for (const playerId of this.roster) {
            if (playerId === selfId) continue;
            const hero = heroForPlayer(playerId);
            if (hero && !hero.IsNull()) return hero;
        }
        return undefined;
    }
}
