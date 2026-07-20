/**
 * Roaming "match director" camera for the recording client (player 0) — makes
 * a bot-vs-bot e2e match watchable by pointing the camera at the hottest
 * fight instead of leaving it wherever the last cast happened to leave it
 * (systems/qualityGate/qualityGate.ts's demo camera only follows ONE bot's
 * casts; this follows the match). Opt-in via `archer_wars_e2e_director`.
 *
 * Pure focus-picking logic lives at the top so vitest can import it without
 * any engine globals (mirrors the qualityGate/effectChecks.ts pattern);
 * engine-facing event/timer wiring lives in the `MatchDirector` class below.
 */
import { heroForPlayer } from "../lib/heroResolve";

/** Alive bot hero, flattened to the fields pickFocus needs. */
export interface FocusHero {
    playerId: number;
    x: number;
    y: number;
    /** Game time of this hero's last damage dealt or taken (combat recency). */
    lastCombatAt?: number;
    /** True if the hero is mid-cast/channel this tick. */
    casting?: boolean;
}

/** Most recent kill credit, for the post-kill snap-to-killer window. */
export interface LastKill {
    playerId: number;
    at: number;
}

/** Seconds after a kill that the camera stays pinned on the killer. */
const KILL_FOCUS_WINDOW_S = 2.5;
/** A hero counts as "in the fight" if casting, or it dealt/took damage within this window. */
export const COMBAT_ACTIVE_WINDOW_S = 5;
/** Cluster radius (game units) for "densest fight" scoring. */
const CLUSTER_RADIUS = 1400;

/**
 * Which playerId the director camera should point at right now.
 *
 *  - Within KILL_FOCUS_WINDOW_S of a kill, focus the killer — IF it's still
 *    alive (present in `heroes`). A killer who died in the meantime (or a
 *    stale/unresolved credit) falls through to the cluster rule below rather
 *    than pointing at nothing.
 *  - Otherwise focus whichever hero has the most OTHER heroes within
 *    `clusterRadius` of it — the densest fight on the map. Ties break to the
 *    lowest playerId for determinism (stable across identical frames).
 *  - Empty roster (nobody left alive to look at) returns undefined.
 */
export function pickFocus(
    heroes: readonly FocusHero[],
    lastKill: LastKill | undefined,
    now: number,
    clusterRadius: number = CLUSTER_RADIUS,
): number | undefined {
    if (heroes.length === 0) return undefined;

    if (lastKill !== undefined && now - lastKill.at <= KILL_FOCUS_WINDOW_S) {
        const killer = heroes.find(h => h.playerId === lastKill.playerId);
        if (killer !== undefined) return killer.playerId;
    }

    // Restrict to heroes actually in the fight — casting now, or damaged
    // recently. In a spread-out FFA this stops the camera parking on an idle
    // hero while combat happens elsewhere (spec 002 FR-009). Fall back to the
    // full roster only when nobody qualifies (early game, lull between fights).
    const active = heroes.filter(
        h => h.casting === true || (h.lastCombatAt !== undefined && now - h.lastCombatAt <= COMBAT_ACTIVE_WINDOW_S),
    );
    const pool = active.length > 0 ? active : heroes;

    let bestId = pool[0].playerId;
    let bestCount = -1;
    for (const h of pool) {
        let count = 0;
        for (const other of pool) {
            if (other.playerId === h.playerId) continue;
            const dx = other.x - h.x;
            const dy = other.y - h.y;
            if (dx * dx + dy * dy <= clusterRadius * clusterRadius) count++;
        }
        if (count > bestCount || (count === bestCount && h.playerId < bestId)) {
            bestCount = count;
            bestId = h.playerId;
        }
    }
    return bestId;
}

/**
 * Follow-mode resolver (spec 2026-07-14, `archer_wars_e2e_follow`). When a
 * follow target is supplied (its playerId — already resolved by the engine side
 * to a hero that is alive and matches the follow name), it is framed
 * unconditionally: no kill-snap, no cluster roam. That keeps the camera pinned
 * on the chosen archer while it lives; `focusPoint` still widens the frame to
 * the skirmish it's in. `undefined` (follow off, or the target dead/absent) →
 * the ordinary roaming `pickFocus`. Pure so vitest covers both branches.
 */
export function resolveDirectorFocus(
    followId: number | undefined,
    heroes: readonly FocusHero[],
    lastKill: LastKill | undefined,
    now: number,
    clusterRadius: number = CLUSTER_RADIUS,
): number | undefined {
    if (followId !== undefined) return followId;
    return pickFocus(heroes, lastKill, now, clusterRadius);
}

/**
 * The look-at POINT for a chosen focus hero: the centroid of that hero and
 * every other hero within `clusterRadius` of it. Framing the whole local
 * skirmish (not one hero's exact spot) keeps the fight on screen even as
 * individuals juke — a single-hero look-at kept landing on empty field a beat
 * after the hero moved (VM 2026-07-09). Returns undefined if the focus hero
 * isn't in the list (dead/absent).
 */
export function focusPoint(
    heroes: readonly FocusHero[],
    focusId: number,
    clusterRadius: number = CLUSTER_RADIUS,
): { x: number; y: number } | undefined {
    const focus = heroes.find(h => h.playerId === focusId);
    if (focus === undefined) return undefined;
    let sx = focus.x;
    let sy = focus.y;
    let n = 1;
    for (const other of heroes) {
        if (other.playerId === focus.playerId) continue;
        const dx = other.x - focus.x;
        const dy = other.y - focus.y;
        if (dx * dx + dy * dy <= clusterRadius * clusterRadius) {
            sx += other.x;
            sy += other.y;
            n++;
        }
    }
    return { x: sx / n, y: sy / n };
}

/**
 * Focus is PUBLISHED to this net table (key "focus" -> {x, y}) for the Panorama
 * camera director to act on — the server-side PlayerResource.SetCameraTarget
 * does NOT move the tools recording client's camera here (verified on the VM
 * 2026-07-09: camera stayed parked on map center for a whole match while bots
 * fought all over the field), whereas the client-side GameUI camera call the
 * cameraClamp already uses DOES. So vscripts only decides WHERE to look;
 * content/panorama/scripts/custom_game/cameraDirector.ts moves the camera.
 */
const DIRECTOR_NET_TABLE = "archer_wars_director";
/**
 * Recording client (VM launches as host = player 0). Server-side
 * SetCameraTarget onto the focus hero is what actually moves the tools host
 * camera continuously — proven by the skill showcase (2026-07-11: caster
 * centred every cast). The earlier client-only net-table route left the match
 * camera parked on the idle host hero ~half the time (2026-07-11 frame audit),
 * so the director now server-locks onto the focus hero AND publishes the point
 * (the point still feeds any client-side easing / non-host spectators).
 */
const RECORDING_CLIENT = 0 as PlayerID;
/**
 * How often the camera re-frames the fight outside the kill snap. Short (0.75s)
 * so a moving skirmish stays centered — at 2s the look-at lagged the fight and
 * frames kept landing on empty field a beat after everyone moved.
 */
const RETHINK_INTERVAL_S = 0.75;
/** Max player slot to scan for alive bot heroes (mirrors e2eBots.ts). */
const MAX_PLAYER_SLOTS = 24;

function directorEnabled(): boolean {
    return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_director") ?? 0) > 0;
}

/**
 * The base unit name the camera should follow (spec 2026-07-14). Empty string
 * (the default) means roam. For the Shadow-POV recording this is
 * `npc_dota_hero_drow_ranger` — the BASE hero name, per the OAA invariant that
 * `GetUnitName()` returns the base name even for overridden archer classes.
 */
function followName(): string {
    return Convars.GetStr("archer_wars_e2e_follow") ?? "";
}

/**
 * Resolve the follow convar to the playerId of an ALIVE bot whose hero base
 * name matches. Returns undefined when follow is off, or the target is dead /
 * not yet spawned (director then roams until it returns). Lowest playerId wins
 * if the class round-robin happened to seat two heroes of the same name.
 */
function resolveFollowId(): number | undefined {
    const name = followName();
    if (name === "") return undefined;
    for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
        const playerId = id as PlayerID;
        if (!PlayerResource.IsValidPlayerID(playerId)) continue;
        if (!PlayerResource.IsFakeClient(playerId)) continue;
        const hero = heroForPlayer(playerId);
        if (hero !== undefined && hero.IsAlive() && hero.GetUnitName() === name) return id;
    }
    return undefined;
}

export class MatchDirector {
    private started = false;
    private lastKill: LastKill | undefined;
    /** playerId -> game time of last damage dealt or taken (combat recency for pickFocus). */
    private readonly lastCombatAt = new Map<number, number>();

    /**
     * Engages the roaming camera. No-op unless tools mode + the convar are
     * both set, so wiring this in unconditionally (e2eBots.ts) is safe for
     * every other run mode.
     */
    public start(): void {
        if (this.started || !directorEnabled()) return;
        this.started = true;
        print("[DIRECTOR] roaming camera engaged");

        ListenToGameEvent("entity_killed", event => this.onEntityKilled(event), undefined);
        ListenToGameEvent("entity_hurt", event => this.onEntityHurt(event), undefined);
        Timers.CreateTimer(RETHINK_INTERVAL_S, () => this.rethink());
    }

    /** Stamp both attacker and victim as "in combat now" so pickFocus favours them. */
    private onEntityHurt(event: EntityHurtEvent): void {
        const now = GameRules.GetGameTime();
        const victim = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
        const attacker = EntIndexToHScript(event.entindex_attacker) as CDOTA_BaseNPC | undefined;
        for (const unit of [victim, attacker]) {
            const owner = unit?.GetPlayerOwnerID();
            if (owner !== undefined && owner !== -1) this.lastCombatAt.set(owner, now);
        }
    }

    /**
     * Same killer-credit resolution as GameMode.onEntityKilled: only real-hero
     * kills count (skip ward/creep/tower kills — not the "fight" this camera
     * cares about), and the credited killer is the attacker's player owner,
     * excluding self-kills and unresolved (-1) owners. If the credit can't be
     * resolved, leave lastKill as-is rather than throwing — a missed snap just
     * means the periodic rethink picks up the fight instead.
     */
    private onEntityKilled(event: EntityKilledEvent): void {
        const killed = EntIndexToHScript(event.entindex_killed) as CDOTA_BaseNPC | undefined;
        if (!killed || !killed.IsRealHero()) return;

        const attacker = EntIndexToHScript(event.entindex_attacker) as CDOTA_BaseNPC | undefined;
        const owner = attacker?.GetPlayerOwnerID();
        if (owner === undefined || owner === -1 || owner === killed.GetPlayerOwnerID()) return; // no self-kill snap

        this.lastKill = { playerId: owner, at: GameRules.GetGameTime() };

        // Follow mode: while the followed archer is alive the camera stays on
        // it (Shadow-centric POV) — do NOT snap away to a kill elsewhere. The
        // snap resumes only once the follow target is dead/absent (resolveFollowId
        // → undefined), which is exactly when the roam is wanted.
        if (resolveFollowId() !== undefined) return;

        // Snap immediately so the recording cuts to the action without
        // waiting up to RETHINK_INTERVAL_S — the periodic timer takes over
        // from here (and re-confirms the killer is still alive next tick).
        const killerHero = heroForPlayerId(owner);
        if (killerHero !== undefined && killerHero.IsAlive()) {
            PlayerResource.SetCameraTarget(RECORDING_CLIENT, killerHero);
            const p = killerHero.GetAbsOrigin();
            publishPoint(p.x, p.y);
        }
    }

    /** Self-rescheduling: gather the alive bot roster, pick + frame the fight. */
    private rethink(): number {
        const now = GameRules.GetGameTime();
        const heroes = this.aliveBotHeroFoci(now);
        // Follow mode pins the chosen archer (when alive); otherwise roam. The
        // resolved id is always an alive bot present in `heroes`, so focusPoint
        // still widens the frame to the skirmish it is in.
        const focusId = resolveDirectorFocus(resolveFollowId(), heroes, this.lastKill, now);
        if (focusId !== undefined) {
            // Server-lock the host camera onto the focus hero (continuous follow),
            // AND publish the local-skirmish centroid point for client easing.
            const focusHero = heroForPlayerId(focusId as PlayerID);
            if (focusHero !== undefined && focusHero.IsAlive()) {
                PlayerResource.SetCameraTarget(RECORDING_CLIENT, focusHero);
            }
            const point = focusPoint(heroes, focusId);
            if (point !== undefined) publishPoint(point.x, point.y);
        }
        return RETHINK_INTERVAL_S;
    }

    /** Alive bot heroes enriched with combat recency + casting flag for pickFocus. */
    private aliveBotHeroFoci(now: number): FocusHero[] {
        const foci: FocusHero[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (!PlayerResource.IsFakeClient(playerId)) continue;
            const hero = heroForPlayer(playerId);
            if (hero === undefined || !hero.IsAlive()) continue;
            const pos = hero.GetAbsOrigin();
            foci.push({
                playerId: id,
                x: pos.x,
                y: pos.y,
                lastCombatAt: this.lastCombatAt.get(id),
                casting: hero.IsChanneling() || hero.GetCurrentActiveAbility() !== undefined,
            });
        }
        return foci;
    }
}

/**
 * Publish the look-at POINT for the Panorama camera director. `t` (game time)
 * is included so the client only moves on a fresh update (and could ease
 * between points instead of snapping).
 */
function publishPoint(x: number, y: number): void {
    CustomNetTables.SetTableValue(DIRECTOR_NET_TABLE, "focus", { x, y, t: GameRules.GetGameTime() });
}

/** heroForPlayer, PlayerID-cast for callers that only have a raw number. */
function heroForPlayerId(playerId: PlayerID): CDOTA_BaseNPC_Hero | undefined {
    return heroForPlayer(playerId);
}
