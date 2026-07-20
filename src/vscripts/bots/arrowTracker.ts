import { Vec2, add, scale } from "./vec";

/**
 * Registry of live projectile/zone threats bots can perceive and dodge.
 *
 * The engine exposes NO API to enumerate in-flight projectiles from Lua —
 * but every damaging arrow in this game is fired by our own ability code
 * (`CreateLinearProjectile` in archer_arrow / spread / sniper / explosive)
 * and Holy Arrow is our own delayed ground AoE. Each launch site registers
 * its shot here (see bots/threatRegistrySingleton.ts + the ability hooks),
 * making this registry the bots' only — and complete — projectile sense.
 *
 * Difficulty gates what a bot actually reacts to: `dodge.perceivedThreats`
 * filters by reaction delay and ownership; this module just does bookkeeping
 * and kinematics. Times are seconds (GameRules.GetGameTime domain).
 */
export interface ArrowThreatRecord {
    kind: "arrow";
    abilityName: string;
    casterPlayerId: number;
    origin: Vec2;
    dir: Vec2;
    speed: number;
    /** Max travel distance; the arrow expires after distance/speed seconds. */
    distance: number;
    radius: number;
    firedAt: number;
}

export interface ZoneThreatRecord {
    kind: "zone";
    abilityName: string;
    casterPlayerId: number;
    center: Vec2;
    radius: number;
    /** When the delayed AoE lands; the zone is harmless (expired) after. */
    impactAt: number;
    firedAt: number;
}

export type ThreatRecord = ArrowThreatRecord | ZoneThreatRecord;

export const MAX_TRACKED_THREATS = 128;

export function arrowPositionAt(a: ArrowThreatRecord, now: number): Vec2 {
    return add(a.origin, scale(a.dir, a.speed * (now - a.firedAt)));
}

export function threatExpired(t: ThreatRecord, now: number): boolean {
    if (t.kind === "arrow") return t.speed * (now - t.firedAt) > t.distance;
    return now > t.impactAt;
}

export class ThreatRegistry {
    private threats: ThreatRecord[] = [];

    track(t: ThreatRecord): void {
        this.threats.push(t);
        while (this.threats.length > MAX_TRACKED_THREATS) this.threats.shift();
    }

    /**
     * Drops expired records so memory stays bounded. Called ONCE per engine
     * tick (Perception.updateTracks) instead of once per reader — with nine
     * bots the old per-`live()` filter rebuilt the array nine times a tick.
     */
    prune(now: number): void {
        this.threats = this.threats.filter(t => !threatExpired(t, now));
    }

    /**
     * The tracked records, as a stable reference (no copy, no filter). Readers
     * must still tolerate a record that expired since the last prune —
     * `dodge.perceivedThreats` re-checks `threatExpired` per bot anyway.
     */
    live(): ThreatRecord[] {
        return this.threats;
    }
}
