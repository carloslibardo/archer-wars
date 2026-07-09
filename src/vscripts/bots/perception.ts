import { shopPoints } from "../lib/arenaManifest";
import { heroForPlayer } from "../lib/heroResolve";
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
    shopPos?: Vec2;
    insideShopZone: boolean;
}

const MAX_PLAYER_SLOTS = 24;
const SHOP_ENTITY_NAME = "archer_wars_shop_zone";

/**
 * Nearest shop origin to `selfPos`. Map v2 runs two shops (arena center +
 * a fixed point out west), so a bot must beeline to whichever is closest
 * rather than always the center — mirrors ShopZone, which sells at ANY zone.
 */
export function nearestShopPos(selfPos: Vec2, origins: readonly Vec2[]): Vec2 {
    let best = origins[0];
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

    constructor(private readonly registry: ThreatRegistry) {}

    /** Called once per engine tick, before any agent thinks. */
    updateTracks(): void {
        const now = GameRules.GetGameTime();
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
            const vel = prev && now > prev.time ? scale(sub(pos, prev.pos), 1 / (now - prev.time)) : vec(0, 0);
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
        enemies.sort((a, b) => a.distance - b.distance);

        return {
            now,
            selfPos,
            selfHpPct: hero.GetHealthPercent() / 100,
            selfManaPct: hero.GetMaxMana() > 0 ? hero.GetMana() / hero.GetMaxMana() : 0,
            gold: PlayerResource.GetGold(playerId),
            enemies,
            threats: perceivedThreats(this.registry.live(now), playerId, now, reactionMs),
            shopPos: nearestShopPos(selfPos, this.resolveShopOrigins()),
            insideShopZone,
        };
    }

    /**
     * Every placed `archer_wars_shop_zone` entity, else the arena-manifest shop
     * points — the same fallback ShopZone uses, so bots path to a real shop
     * even before the Hammer triggers exist.
     */
    private resolveShopOrigins(): Vec2[] {
        const origins: Vec2[] = [];
        let handle = Entities.FindByName(undefined, SHOP_ENTITY_NAME);
        while (handle) {
            const o = handle.GetAbsOrigin();
            origins.push(vec(o.x, o.y));
            handle = Entities.FindByName(handle, SHOP_ENTITY_NAME);
        }
        if (origins.length > 0) return origins;
        return shopPoints().map(p => vec(p[0], p[1]));
    }
}
