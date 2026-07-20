import { shopPoints } from "../lib/arenaManifest";
import { heroForPlayer } from "../lib/heroResolve";
import { explosiveChargeRegistry } from "../lib/explosiveChargeRegistrySingleton";
import { ThreatRecord, ThreatRegistry } from "./arrowTracker";
import { perceivedThreats } from "./dodge";
import { Vec2, dist, scale, sub, vec } from "./vec";

/**
 * Engine→plain-data boundary: builds the world snapshot a BotAgent thinks
 * about. Everything downstream of here is pure and vitest-tested; nothing
 * upstream of here needs mocking.
 *
 * Fair perception: enemy visibility goes through the real fog check
 * (CanEntityBeSeenByMyTeam) — bots never wallhack. Velocity is estimated by
 * position deltas between engine ticks (updateTracks is called once per
 * BotEngine tick, before any agent thinks).
 */
export interface EnemyInfo {
    playerId: PlayerID;
    pos: Vec2;
    vel: Vec2;
    hpPct: number;
    distance: number;
}

export interface BotSnapshot {
    now: number;
    selfPos: Vec2;
    selfHpPct: number;
    selfManaPct: number;
    gold: number;
    /** Visible enemies, sorted nearest-first. */
    enemies: EnemyInfo[];
    /** Threats this bot can perceive (reaction-delay + ownership filtered). */
    threats: ThreatRecord[];
    /** This bot's own planted explosive charges (Demolitionist/Medusa combo). */
    ownCharges: Vec2[];
    /** Nearest shop origin; undefined when the map exposes none at all. */
    shopPos?: Vec2;
    insideShopZone: boolean;
}

const MAX_PLAYER_SLOTS = 24;
const SHOP_ENTITY_NAME = "archer_wars_shop_zone";
/**
 * Per-tick displacement above this implies a teleport/hook/swap, not running:
 * the fastest achievable hero move speed in Dota is 550 u/s, so 700 leaves
 * headroom for a haste burst while still rejecting a blink-sized jump. A
 * discontinuity fed into the velocity estimate makes lead-aim fire at empty
 * ground for the following second.
 */
const MAX_TRACK_SPEED = 700;
/** How long a manifest-fallback shop resolution is trusted before re-walking entities. */
const SHOP_ORIGIN_RETRY_SECONDS = 30;

/** Sorts nearest-first; a NaN distance sinks to the end instead of scrambling the order. */
function byDistance(a: EnemyInfo, b: EnemyInfo): number {
    const da = a.distance !== a.distance ? Infinity : a.distance; // NaN check (NaN !== NaN)
    const db = b.distance !== b.distance ? Infinity : b.distance;
    return da - db;
}

/**
 * Nearest shop origin to `selfPos`. Map v2 runs two shops (arena center +
 * a fixed point out west), so a bot must beeline to whichever is closest
 * rather than always the center — mirrors ShopZone, which sells at ANY zone.
 * Undefined when there is no shop at all (callers fall back to hunting).
 */
export function nearestShopPos(selfPos: Vec2, origins: readonly Vec2[]): Vec2 | undefined {
    let best = origins[0] as Vec2 | undefined;
    if (best === undefined) return undefined;
    for (const p of origins) if (dist(selfPos, p) < dist(selfPos, best)) best = p;
    return best;
}

interface Track {
    pos: Vec2;
    vel: Vec2;
    time: number;
}

export class Perception {
    private tracks = new Map<PlayerID, Track>();
    /** Shop origins never move — resolved once (entity walk) and reused. */
    private shopOrigins?: Vec2[];
    private shopOriginsFromEntities = false;
    private shopOriginsCheckedAt = -1e9;

    constructor(private readonly registry: ThreatRegistry) {}

    /** Called once per engine tick, before any agent thinks. */
    updateTracks(): void {
        const now = GameRules.GetGameTime();
        // Threat pruning is engine-tick work, not per-agent work — doing it here
        // means N agents share one pass instead of re-filtering the array N times.
        this.registry.prune(now);
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            const hero = heroForPlayer(playerId); // bots: assigned, not selected
            if (!hero || hero.IsNull() || !hero.IsAlive()) {
                this.tracks.delete(playerId);
                continue;
            }
            const origin = hero.GetAbsOrigin();
            const pos = vec(origin.x, origin.y);
            const prev = this.tracks.get(playerId);
            let vel = vec(0, 0);
            if (prev && now > prev.time) {
                const dt = now - prev.time;
                const delta = sub(pos, prev.pos);
                // Teleport/hook/swap: a discontinuity is not velocity — drop it
                // for this tick rather than aiming a second into empty ground.
                if (dist(pos, prev.pos) <= MAX_TRACK_SPEED * dt) vel = scale(delta, 1 / dt);
            }
            this.tracks.set(playerId, { pos, vel, time: now });
        }
    }

    snapshotFor(
        hero: CDOTA_BaseNPC_Hero,
        playerId: PlayerID,
        reactionMs: number,
        insideShopZone: boolean,
    ): BotSnapshot {
        const now = GameRules.GetGameTime();
        const selfOrigin = hero.GetAbsOrigin();
        const selfPos = vec(selfOrigin.x, selfOrigin.y);

        const enemies: EnemyInfo[] = [];
        for (let id = 0; id < MAX_PLAYER_SLOTS; id++) {
            const enemyId = id as PlayerID;
            if (enemyId === playerId || !PlayerResource.IsValidPlayerID(enemyId)) continue;
            const enemy = heroForPlayer(enemyId); // bots: assigned, not selected
            if (!enemy || enemy.IsNull() || !enemy.IsAlive()) continue;
            if (enemy.GetTeamNumber() === hero.GetTeamNumber()) continue; // FFA teammates aren't targets
            if (!hero.CanEntityBeSeenByMyTeam(enemy)) continue; // real fog — no wallhacks
            const track = this.tracks.get(enemyId);
            const enemyOrigin = enemy.GetAbsOrigin();
            const pos = vec(enemyOrigin.x, enemyOrigin.y);
            enemies.push({
                playerId: enemyId,
                pos,
                vel: track ? track.vel : vec(0, 0),
                hpPct: enemy.GetHealthPercent() / 100,
                distance: dist(selfPos, pos),
            });
        }
        enemies.sort(byDistance);

        const charges: Vec2[] = [];
        for (const c of explosiveChargeRegistry.peek(hero.entindex())) charges.push(vec(c.x, c.y));

        return {
            now,
            selfPos,
            selfHpPct: hero.GetHealthPercent() / 100,
            selfManaPct: hero.GetMaxMana() > 0 ? hero.GetMana() / hero.GetMaxMana() : 0,
            gold: PlayerResource.GetGold(playerId),
            enemies,
            threats: perceivedThreats(this.registry.live(), playerId, now, reactionMs),
            ownCharges: charges,
            shopPos: nearestShopPos(selfPos, this.shopOriginsCached(now)),
            insideShopZone,
        };
    }

    /**
     * Every placed `archer_wars_shop_zone` entity, else the arena-manifest shop
     * points — the same fallback ShopZone uses, so bots path to a real shop
     * even before the Hammer triggers exist. Shops are static map geometry, so
     * a successful entity walk runs ONCE per engine rather than once per bot
     * per tick; a manifest fallback is re-checked occasionally in case the
     * triggers spawned after the first bot thought.
     */
    private shopOriginsCached(now: number): Vec2[] {
        const cached = this.shopOrigins;
        if (
            cached !== undefined &&
            (this.shopOriginsFromEntities || now - this.shopOriginsCheckedAt < SHOP_ORIGIN_RETRY_SECONDS)
        ) {
            return cached;
        }
        const fromEntities = this.entityShopOrigins();
        this.shopOriginsCheckedAt = now;
        this.shopOriginsFromEntities = fromEntities.length > 0;
        this.shopOrigins = fromEntities.length > 0 ? fromEntities : shopPoints().map(p => vec(p[0], p[1]));
        return this.shopOrigins;
    }

    private entityShopOrigins(): Vec2[] {
        const origins: Vec2[] = [];
        let handle = Entities.FindByName(undefined, SHOP_ENTITY_NAME);
        while (handle) {
            const o = handle.GetAbsOrigin();
            origins.push(vec(o.x, o.y));
            handle = Entities.FindByName(handle, SHOP_ENTITY_NAME);
        }
        return origins;
    }
}
