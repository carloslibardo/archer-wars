import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotAgent } from "../botAgent";
import { DIFFICULTY_ORDER, DIFFICULTY_TIERS, E2E_SMOKE_PROFILE } from "../difficulty";
import { Perception } from "../perception";
import { personaFor } from "../persona";
import { threatRegistry } from "../threatRegistrySingleton";
import type { ShopZone } from "../../systems/shopZone";

/**
 * Integration coverage for BotAgent.think() — the whole per-tick decision
 * wiring that drives real-match bots (BotEngine → startAgentTimer → think()).
 *
 * WHY THIS EXISTS: think() was exercised by NO unit test and NO smoke path
 * (the e2e smoke drives its bots through E2EBots.think, a separate loop), so a
 * throw anywhere inside it was invisible — and timers.lua DROPS a timer whose
 * callback throws, which permanently freezes that bot (the 2026-07-06 "bots
 * idle / no retaliation" bug, mechanism B). These tests mock the minimal Dota
 * API surface think() touches and assert a full tick completes without
 * throwing across every FSM state and difficulty tier, so a regression fails
 * CI instead of silently freezing bots in-game.
 *
 * The per-state DECISION logic (waypoint roll, target select, aim lead, dodge)
 * is unit-tested purely elsewhere (huntNav/targetSelect/aim/dodge tests); this
 * file guards the engine-boundary wiring that stitches them together.
 */

type Vec3 = { x: number; y: number; z: number };

interface FakeHeroOpts {
    origin?: Vec3;
    alive?: boolean;
    hpPct?: number; // 0..100
    unitName?: string;
    visibleToOthers?: boolean;
    castableAbilities?: string[];
    /** Simulates a cast order in flight (turn + cast point windup). */
    casting?: boolean;
}

/** A hero stub covering every method think() and its helpers call. */
function makeHero(id: number, opts: FakeHeroOpts = {}) {
    const origin = opts.origin ?? { x: 100 * id, y: 0, z: 128 };
    const castable = opts.castableAbilities ?? ["archer_arrow"];
    return {
        IsNull: () => false,
        IsAlive: () => opts.alive ?? true,
        GetAbsOrigin: () => origin,
        GetHealthPercent: () => opts.hpPct ?? 100,
        GetMaxMana: () => 300,
        GetMana: () => 300,
        GetUnitName: () => opts.unitName ?? "npc_dota_hero_windrunner",
        GetPlayerOwnerID: () => id,
        GetTeamNumber: () => id + 2,
        entindex: () => 100 + id,
        CanEntityBeSeenByMyTeam: () => opts.visibleToOthers ?? true,
        FindAbilityByName: (name: string) => ({
            IsFullyCastable: () => castable.includes(name),
            GetSpecialValueFor: () => 900,
        }),
        FindItemInInventory: () => undefined,
        GetItemInSlot: () => undefined,
        GetCurrentActiveAbility: () => (opts.casting ? { IsNull: () => false } : undefined),
        MoveToPosition: vi.fn(),
        CastAbilityNoTarget: vi.fn(),
        CastAbilityOnPosition: vi.fn(),
    };
}

type Hero = ReturnType<typeof makeHero>;

/** Installs the Dota globals think() reaches through. */
function installDota(heroes: Map<number, Hero>, gold: Map<number, number>, now: number): void {
    vi.stubGlobal("GameRules", { GetGameTime: () => now });
    vi.stubGlobal("HeroList", { GetHeroCount: () => 0, GetHero: () => undefined });
    vi.stubGlobal("Entities", { FindByName: () => undefined });
    vi.stubGlobal("PlayerResource", {
        GetSelectedHeroEntity: (id: number) => heroes.get(id),
        GetPlayer: () => undefined,
        IsValidPlayerID: (id: number) => heroes.has(id),
        GetGold: (id: number) => gold.get(id) ?? 0,
    });
    vi.stubGlobal("Vector", (x = 0, y = 0, z = 0) => ({ x, y, z }));
    vi.stubGlobal("GetGroundPosition", (v: Vec3) => v);
    vi.stubGlobal("RandomFloat", () => 0.5);
    vi.stubGlobal("print", () => {
        /* swallow */
    });
}

const SELF_ID = 0;
const ENEMY_ID = 1;
const fakeShopZone = { isPlayerInside: () => false } as unknown as ShopZone;

function buildAgent(params = E2E_SMOKE_PROFILE): BotAgent {
    return new BotAgent(
        SELF_ID as PlayerID,
        params,
        personaFor(SELF_ID),
        new Perception(threatRegistry),
        fakeShopZone,
        () => 0.5, // deterministic rng
        () => true, // canPath: everything reachable
    );
}

describe("BotAgent.think() integration tick", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("hunts without throwing when no enemy is visible", () => {
        const self = makeHero(SELF_ID);
        installDota(new Map([[SELF_ID, self]]), new Map(), 10);
        const agent = buildAgent();
        expect(() => agent.think()).not.toThrow();
        // No enemy → the bot must at least issue a roam move (proves the hunt
        // branch actually reached MoveToPosition, not just returned early).
        expect(self.MoveToPosition).toHaveBeenCalled();
    });

    it("engages a visible enemy without throwing", () => {
        const self = makeHero(SELF_ID, { origin: { x: 0, y: 0, z: 128 } });
        const enemy = makeHero(ENEMY_ID, { origin: { x: 600, y: 0, z: 128 } });
        installDota(new Map([[SELF_ID, self], [ENEMY_ID, enemy]]), new Map(), 10);
        const agent = buildAgent();
        expect(() => agent.think()).not.toThrow();
        // Enemy in range → the bot moves (orbit) and/or fires — either way it
        // must have acted on the enemy.
        const acted =
            self.MoveToPosition.mock.calls.length > 0 ||
            self.CastAbilityOnPosition.mock.calls.length > 0;
        expect(acted).toBe(true);
    });

    it("holds engage orders while a cast is winding up (no windup-cancel loop)", () => {
        // Regression: 2026-07-07 EngineDrive smoke — re-issuing orbit-move +
        // cast every 0.25s tick cancelled the turn+cast-point windup forever
        // (~39 cast orders/s, zero arrows released, zero kills in 10 min).
        const selfOpts: FakeHeroOpts = { origin: { x: 0, y: 0, z: 128 } };
        const self = makeHero(SELF_ID, selfOpts);
        const enemy = makeHero(ENEMY_ID, { origin: { x: 600, y: 0, z: 128 } });
        const heroes = new Map([[SELF_ID, self], [ENEMY_ID, enemy]]);
        const agent = buildAgent();

        // Tick 1: target acquired → human target-switch pause, orbit only.
        installDota(heroes, new Map(), 10);
        agent.think();

        // Tick 2, past the pause → fires (sets the cast-hold window).
        self.CastAbilityOnPosition.mockClear();
        installDota(heroes, new Map(), 10.5);
        agent.think();
        expect(self.CastAbilityOnPosition).toHaveBeenCalledTimes(1);

        // Tick 3, cast order still winding up → NO new orders.
        selfOpts.casting = true;
        self.MoveToPosition.mockClear();
        self.CastAbilityOnPosition.mockClear();
        installDota(heroes, new Map(), 10.75);
        agent.think();
        expect(self.MoveToPosition).not.toHaveBeenCalled();
        expect(self.CastAbilityOnPosition).not.toHaveBeenCalled();

        // Past the hold window (stuck-cast timeout) → orders flow again.
        self.MoveToPosition.mockClear();
        self.CastAbilityOnPosition.mockClear();
        installDota(heroes, new Map(), 12);
        agent.think();
        const acted =
            self.MoveToPosition.mock.calls.length > 0 ||
            self.CastAbilityOnPosition.mock.calls.length > 0;
        expect(acted).toBe(true);
    });

    it("retreats at low HP with an enemy present without throwing", () => {
        const self = makeHero(SELF_ID, { hpPct: 15, origin: { x: 0, y: 0, z: 128 } });
        const enemy = makeHero(ENEMY_ID, { origin: { x: 400, y: 0, z: 128 } });
        // hard tier: retreatHpPct 0.35 + kite-fire while fleeing → widest path.
        installDota(new Map([[SELF_ID, self], [ENEMY_ID, enemy]]), new Map(), 10);
        const agent = buildAgent(DIFFICULTY_TIERS.hard);
        expect(() => agent.think()).not.toThrow();
        expect(self.MoveToPosition).toHaveBeenCalled();
    });

    it("ticks a dead bot without throwing (respawn-shop branch)", () => {
        const self = makeHero(SELF_ID, { alive: false });
        // full shopping tier + gold so the dead branch queues a respawn buy.
        installDota(new Map([[SELF_ID, self]]), new Map([[SELF_ID, 5000]]), 10);
        const agent = buildAgent(DIFFICULTY_TIERS.hard);
        expect(() => agent.think()).not.toThrow();
    });

    it("survives many consecutive ticks (stuck watchdog + re-roll)", () => {
        const self = makeHero(SELF_ID); // never moves → triggers stuck detection
        const heroes = new Map([[SELF_ID, self]]);
        const gold = new Map<number, number>();
        const agent = buildAgent(DIFFICULTY_TIERS.medium);
        for (let tick = 0; tick < 8; tick++) {
            installDota(heroes, gold, 10 + tick); // advance game time each tick
            expect(() => agent.think()).not.toThrow();
        }
    });

    it("completes a hunt tick without throwing on every difficulty tier", () => {
        for (const tier of DIFFICULTY_ORDER) {
            const self = makeHero(SELF_ID);
            installDota(new Map([[SELF_ID, self]]), new Map(), 10);
            const agent = buildAgent(DIFFICULTY_TIERS[tier]);
            expect(() => agent.think(), `tier ${tier} threw`).not.toThrow();
            vi.unstubAllGlobals();
        }
    });
});
