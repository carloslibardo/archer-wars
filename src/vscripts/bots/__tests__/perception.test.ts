import { afterEach, describe, expect, it, vi } from "vitest";
import { ThreatRegistry } from "../arrowTracker";
import { Perception, nearestShopPos } from "../perception";
import { vec } from "../vec";

/**
 * Engine-boundary coverage for Perception: velocity estimation (including the
 * teleport clamp), the fog/team/alive gates on the enemy list, dead-hero track
 * eviction and the shop-origin cache. These paths ran on every bot on every
 * tick yet had no test — only the pure `nearestShopPos` selector did.
 */

type Vec3 = { x: number; y: number; z: number };

interface HeroOpts {
    origin?: Vec3;
    alive?: boolean;
    hpPct?: number;
    team?: number;
    visible?: boolean;
    entindex?: number;
}

function makeHero(id: number, opts: HeroOpts = {}) {
    const state = { origin: opts.origin ?? { x: 0, y: 0, z: 128 }, alive: opts.alive ?? true, visible: opts.visible ?? true };
    return {
        state,
        IsNull: () => false,
        IsAlive: () => state.alive,
        GetAbsOrigin: () => state.origin,
        GetHealthPercent: () => opts.hpPct ?? 100,
        GetMaxMana: () => 300,
        GetMana: () => 150,
        GetTeamNumber: () => opts.team ?? id + 2,
        entindex: () => opts.entindex ?? 100 + id,
        // The OTHER hero asks `self.CanEntityBeSeenByMyTeam(enemy)`, so the flag
        // that matters lives on the enemy — mirror it through the argument.
        CanEntityBeSeenByMyTeam: (other: { state: { visible: boolean } }) => other.state.visible,
    };
}

type Hero = ReturnType<typeof makeHero>;

function installDota(heroes: Map<number, Hero>, now: number, gold = 0): void {
    vi.stubGlobal("GameRules", { GetGameTime: () => now });
    vi.stubGlobal("HeroList", { GetHeroCount: () => 0, GetHero: () => undefined });
    vi.stubGlobal("Entities", { FindByName: () => undefined }); // no shop entities → manifest fallback
    vi.stubGlobal("PlayerResource", {
        GetSelectedHeroEntity: (id: number) => heroes.get(id),
        GetPlayer: () => undefined,
        IsValidPlayerID: (id: number) => heroes.has(id),
        GetGold: () => gold,
    });
}

const SELF = 0;
const ENEMY = 1;

function snapshot(p: Perception, heroes: Map<number, Hero>): ReturnType<Perception["snapshotFor"]> {
    return p.snapshotFor(heroes.get(SELF) as never, SELF as PlayerID, 0, false);
}

describe("Perception.updateTracks velocity", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("estimates velocity from the per-tick displacement", () => {
        const self = makeHero(SELF);
        const enemy = makeHero(ENEMY, { origin: { x: 0, y: 0, z: 128 } });
        const heroes = new Map([[SELF, self], [ENEMY, enemy]]);
        const p = new Perception(new ThreatRegistry());

        installDota(heroes, 10);
        p.updateTracks();
        enemy.state.origin = { x: 100, y: 0, z: 128 }; // 100 units in 0.25s = 400 u/s
        installDota(heroes, 10.25);
        p.updateTracks();

        const snap = snapshot(p, heroes);
        expect(snap.enemies[0].vel.x).toBeCloseTo(400);
    });

    it("zeroes the velocity for a teleport-sized jump (blink/hook/swap)", () => {
        const self = makeHero(SELF);
        const enemy = makeHero(ENEMY, { origin: { x: 0, y: 0, z: 128 } });
        const heroes = new Map([[SELF, self], [ENEMY, enemy]]);
        const p = new Perception(new ThreatRegistry());

        installDota(heroes, 10);
        p.updateTracks();
        enemy.state.origin = { x: 1200, y: 0, z: 128 }; // 4800 u/s — impossible on foot
        installDota(heroes, 10.25);
        p.updateTracks();

        const snap = snapshot(p, heroes);
        expect(snap.enemies[0].vel).toEqual(vec(0, 0));
    });

    it("evicts the track of a hero that died", () => {
        const self = makeHero(SELF);
        const enemy = makeHero(ENEMY, { origin: { x: 0, y: 0, z: 128 } });
        const heroes = new Map([[SELF, self], [ENEMY, enemy]]);
        const p = new Perception(new ThreatRegistry());

        installDota(heroes, 10);
        p.updateTracks();
        enemy.state.origin = { x: 100, y: 0, z: 128 };
        installDota(heroes, 10.25);
        p.updateTracks();

        // Death drops the track; the respawn tick therefore starts from zero
        // velocity instead of "teleporting" from the death spot to the fountain.
        enemy.state.alive = false;
        installDota(heroes, 10.5);
        p.updateTracks();
        enemy.state.alive = true;
        enemy.state.origin = { x: 3000, y: 0, z: 128 };
        installDota(heroes, 10.75);
        p.updateTracks();

        expect(snapshot(p, heroes).enemies[0].vel).toEqual(vec(0, 0));
    });
});

describe("Perception.snapshotFor gates", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("omits fogged, dead and same-team heroes; sorts the rest nearest-first", () => {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 }, team: 2 });
        const far = makeHero(1, { origin: { x: 900, y: 0, z: 128 }, team: 3 });
        const near = makeHero(2, { origin: { x: 300, y: 0, z: 128 }, team: 4 });
        const fogged = makeHero(3, { origin: { x: 100, y: 0, z: 128 }, team: 5, visible: false });
        const dead = makeHero(4, { origin: { x: 100, y: 0, z: 128 }, team: 6, alive: false });
        const ally = makeHero(5, { origin: { x: 100, y: 0, z: 128 }, team: 2 }); // same team as self
        const heroes = new Map([[SELF, self], [1, far], [2, near], [3, fogged], [4, dead], [5, ally]]);
        const p = new Perception(new ThreatRegistry());

        installDota(heroes, 10);
        const snap = snapshot(p, heroes);
        expect(snap.enemies.map(e => e.playerId)).toEqual([2, 1]);
    });

    it("resolves shop origins ONCE per engine (entity walk is not per-tick work)", () => {
        const self = makeHero(SELF);
        const heroes = new Map([[SELF, self]]);
        const p = new Perception(new ThreatRegistry());
        let walks = 0;
        installDota(heroes, 10);
        // A single placed shop entity: found once, then cached forever.
        const shop = { GetAbsOrigin: () => ({ x: 500, y: 500, z: 0 }) };
        vi.stubGlobal("Entities", {
            FindByName: (prev: unknown) => {
                if (prev === undefined) {
                    walks++;
                    return shop;
                }
                return undefined;
            },
        });

        expect(snapshot(p, heroes).shopPos).toEqual(vec(500, 500));
        snapshot(p, heroes);
        snapshot(p, heroes);
        expect(walks).toBe(1);
    });
});

describe("nearestShopPos", () => {
    it("is undefined when the map exposes no shop at all", () => {
        expect(nearestShopPos(vec(0, 0), [])).toBeUndefined();
    });
});
