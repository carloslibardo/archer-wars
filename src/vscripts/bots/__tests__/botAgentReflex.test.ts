import { afterEach, describe, expect, it, vi } from "vitest";
import { BotAgent } from "../botAgent";
import { ArrowThreatRecord, ThreatRegistry } from "../arrowTracker";
import { DIFFICULTY_TIERS, DifficultyParams, E2E_SMOKE_PROFILE } from "../difficulty";
import { Perception } from "../perception";
import { personaFor } from "../persona";
import type { ShopZone } from "../../systems/shopZone";

/**
 * Coverage for the three think() paths the existing integration test never
 * reached: the reflex layer (fade rules × tier, the dodge roll and the
 * dodge-lock short-circuit), tryLocate's 4-way rule matrix, and the
 * first-tick cast hold. All three decide whether a bot acts AT ALL on a tick,
 * so a regression here is silent — the bot simply stops reacting.
 */

type Vec3 = { x: number; y: number; z: number };

interface HeroOpts {
    origin?: Vec3;
    hpPct?: number;
    castable?: string[];
    casting?: boolean;
    visible?: boolean;
}

function makeHero(id: number, opts: HeroOpts = {}) {
    const state = { visible: opts.visible ?? true, casting: opts.casting ?? false };
    const castable = opts.castable ?? ["archer_arrow", "archer_fade", "archer_locate"];
    return {
        state,
        IsNull: () => false,
        IsAlive: () => true,
        GetAbsOrigin: () => opts.origin ?? { x: 100 * id, y: 0, z: 128 },
        GetHealthPercent: () => opts.hpPct ?? 100,
        GetMaxMana: () => 300,
        GetMana: () => 300,
        GetUnitName: () => "npc_dota_hero_windrunner",
        GetPlayerOwnerID: () => id,
        GetTeamNumber: () => id + 2,
        entindex: () => 100 + id,
        CanEntityBeSeenByMyTeam: (other: { state: { visible: boolean } }) => other.state.visible,
        FindAbilityByName: (name: string) => ({
            IsFullyCastable: () => castable.includes(name),
            GetSpecialValueFor: () => 900,
        }),
        FindItemInInventory: () => undefined,
        GetItemInSlot: () => undefined,
        GetCurrentActiveAbility: () => (state.casting ? { IsNull: () => false } : undefined),
        MoveToPosition: vi.fn(),
        CastAbilityNoTarget: vi.fn(),
        CastAbilityOnPosition: vi.fn(),
    };
}

type Hero = ReturnType<typeof makeHero>;

function installDota(heroes: Map<number, Hero>, now: number): void {
    vi.stubGlobal("GameRules", { GetGameTime: () => now });
    vi.stubGlobal("HeroList", { GetHeroCount: () => 0, GetHero: () => undefined });
    vi.stubGlobal("Entities", { FindByName: () => undefined });
    vi.stubGlobal("PlayerResource", {
        GetSelectedHeroEntity: (id: number) => heroes.get(id),
        GetPlayer: () => undefined,
        IsValidPlayerID: (id: number) => heroes.has(id),
        GetGold: () => 0,
    });
    vi.stubGlobal("Vector", (x = 0, y = 0, z = 0) => ({ x, y, z }));
    vi.stubGlobal("GetGroundPosition", (v: Vec3) => v);
    vi.stubGlobal("RandomFloat", () => 0.5);
    vi.stubGlobal("print", () => undefined);
}

const SELF = 0;
const ENEMY = 1;
const noShop = { isPlayerInside: () => false } as unknown as ShopZone;

/** An arrow flying straight at the bot at (0,0), impacting in `ttl` seconds. */
function incoming(overrides: Partial<ArrowThreatRecord> = {}): ArrowThreatRecord {
    return {
        kind: "arrow",
        abilityName: "archer_arrow",
        casterPlayerId: 9, // never the bot itself
        origin: { x: -500, y: 0 },
        dir: { x: 1, y: 0 },
        speed: 1000,
        distance: 1500,
        radius: 70,
        firedAt: 10.3, // at now = 10.5 it has flown 200 of the 500 → 0.3s to impact
        ...overrides,
    };
}

/**
 * Reflex-only params: zero reaction delay (these tests are about the fade/dodge
 * rules, not the tier's perception lag) and locate disabled, so the ONLY
 * no-target cast a bot can make here is Fade.
 */
function reflexParams(overrides: Partial<DifficultyParams>): DifficultyParams {
    return { ...DIFFICULTY_TIERS.hard, reactionMs: 0, locateRule: "never", ...overrides };
}

function buildAgent(params: DifficultyParams, registry: ThreatRegistry, rng = () => 0.0): BotAgent {
    return new BotAgent(
        SELF as PlayerID,
        params,
        personaFor(SELF),
        new Perception(registry),
        noShop,
        rng,
        () => true,
    );
}

describe("reflex layer: fade rules", () => {
    afterEach(() => vi.unstubAllGlobals());

    function run(params: DifficultyParams, threats: ArrowThreatRecord[], hpPct: number): Hero {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 }, hpPct });
        const registry = new ThreatRegistry();
        for (const t of threats) registry.track(t);
        installDota(new Map([[SELF, self]]), 10.5); // 0.5s after launch → perceivable
        buildAgent(params, registry).think();
        return self;
    }

    const oneArrow = [incoming()]; // 0.3s to impact — dodgeable
    // Two arrows on the same line = a volley (2+ simultaneous assessments).
    const volley = [incoming(), incoming({ casterPlayerId: 8, origin: { x: -400, y: 0 } })];
    // 0.2s to impact: too close to outrun (the "optimal" extra rule).
    const closeArrow = [incoming({ firedAt: 10.2 })];

    it("'never' never fades, even under a volley at low HP", () => {
        const hero = run(reflexParams({ fadeRule: "never", dodgeChance: 1 }), volley, 10);
        expect(hero.CastAbilityNoTarget).not.toHaveBeenCalled();
    });

    it("'lowHp' fades below the HP threshold and not above it", () => {
        const low = run(reflexParams({ fadeRule: "lowHp" }), oneArrow, 20);
        expect(low.CastAbilityNoTarget).toHaveBeenCalled();
        const healthy = run(reflexParams({ fadeRule: "lowHp" }), oneArrow, 100);
        expect(healthy.CastAbilityNoTarget).not.toHaveBeenCalled();
    });

    it("'bigThreat' fades on a volley but not on a single dodgeable arrow", () => {
        const many = run(reflexParams({ fadeRule: "bigThreat" }), volley, 100);
        expect(many.CastAbilityNoTarget).toHaveBeenCalled();
        const one = run(reflexParams({ fadeRule: "bigThreat" }), oneArrow, 100);
        expect(one.CastAbilityNoTarget).not.toHaveBeenCalled();
    });

    it("'optimal' also fades a single arrow that is too close to outrun", () => {
        expect(run(reflexParams({ fadeRule: "optimal" }), closeArrow, 100).CastAbilityNoTarget).toHaveBeenCalled();
        // ...and 'bigThreat' does NOT — that is the whole difference between them.
        expect(run(reflexParams({ fadeRule: "bigThreat" }), closeArrow, 100).CastAbilityNoTarget).not.toHaveBeenCalled();
    });

    it("falls back to a dodge step when Fade is on cooldown", () => {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 }, castable: ["archer_arrow"] });
        const registry = new ThreatRegistry();
        registry.track(incoming());
        installDota(new Map([[SELF, self]]), 10.5);
        buildAgent(reflexParams({ fadeRule: "optimal", dodgeChance: 1 }), registry).think();
        expect(self.CastAbilityNoTarget).not.toHaveBeenCalled();
        expect(self.MoveToPosition).toHaveBeenCalled();
    });
});

describe("reflex layer: dodge roll and dodge lock", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("skips the dodge when the difficulty roll fails, and still runs the FSM", () => {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 }, castable: ["archer_arrow"] });
        const registry = new ThreatRegistry();
        registry.track(incoming());
        installDota(new Map([[SELF, self]]), 10.5);
        // rng 0.99 >= dodgeChance 0.2 → no dodge; the bot hunts instead.
        buildAgent(reflexParams({ fadeRule: "never", dodgeChance: 0.2 }), registry, () => 0.99).think();
        expect(self.MoveToPosition).toHaveBeenCalled(); // hunt waypoint, not a dodge step
    });

    it("issues no orders at all while the dodge order is still running", () => {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 }, castable: ["archer_arrow"] });
        const registry = new ThreatRegistry();
        registry.track(incoming());
        const agent = buildAgent(reflexParams({ fadeRule: "never", dodgeChance: 1 }), registry);

        installDota(new Map([[SELF, self]]), 10.5);
        agent.think();
        expect(self.MoveToPosition).toHaveBeenCalledTimes(1); // the dodge step

        self.MoveToPosition.mockClear();
        installDota(new Map([[SELF, self]]), 10.6); // inside the 0.4s dodge lock
        agent.think();
        expect(self.MoveToPosition).not.toHaveBeenCalled();
    });
});

describe("tryLocate rule matrix", () => {
    afterEach(() => vi.unstubAllGlobals());

    function castsLocate(locateRule: DifficultyParams["locateRule"], withEnemy: boolean): boolean {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 } });
        const heroes = new Map([[SELF, self]]);
        if (withEnemy) heroes.set(ENEMY, makeHero(ENEMY, { origin: { x: 600, y: 0, z: 128 } }));
        installDota(heroes, 10);
        buildAgent({ ...E2E_SMOKE_PROFILE, locateRule, kitTier: 0 }, new ThreatRegistry()).think();
        const calls = self.CastAbilityNoTarget.mock.calls as unknown[][];
        return calls.length > 0;
    }

    it("'never' never casts locate", () => {
        expect(castsLocate("never", false)).toBe(false);
        expect(castsLocate("never", true)).toBe(false);
    });

    it("'noVisibleEnemy' casts only with nobody in sight", () => {
        expect(castsLocate("noVisibleEnemy", false)).toBe(true);
        expect(castsLocate("noVisibleEnemy", true)).toBe(false);
    });

    it("'hunting' casts only in the HUNT state (an enemy in sight means ENGAGE)", () => {
        expect(castsLocate("hunting", false)).toBe(true);
        expect(castsLocate("hunting", true)).toBe(false);
    });

    it("'offCooldown' casts in any state", () => {
        expect(castsLocate("offCooldown", false)).toBe(true);
        expect(castsLocate("offCooldown", true)).toBe(true);
    });

    it("an unknown rule falls through to the offCooldown branch", () => {
        expect(castsLocate("someday" as DifficultyParams["locateRule"], true)).toBe(true);
    });
});

describe("cast hold covers the tick before the order becomes active", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("holds on the timer alone while the cast order is still queued", () => {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 } });
        const enemy = makeHero(ENEMY, { origin: { x: 600, y: 0, z: 128 } });
        const heroes = new Map([[SELF, self], [ENEMY, enemy]]);
        const agent = buildAgent({ ...E2E_SMOKE_PROFILE, locateRule: "never" }, new ThreatRegistry(), () => 0.5);

        installDota(heroes, 10);
        agent.think(); // acquire target (hold-fire pause)
        installDota(heroes, 10.5);
        agent.think(); // fires → opens the cast-hold window
        expect(self.CastAbilityOnPosition).toHaveBeenCalledTimes(1);

        // Next tick: the order has NOT become the active ability yet (turn not
        // started). Probing GetCurrentActiveAbility here used to let the bot
        // re-issue orbit+cast and cancel its own windup.
        self.MoveToPosition.mockClear();
        self.CastAbilityOnPosition.mockClear();
        installDota(heroes, 10.75);
        agent.think();
        expect(self.MoveToPosition).not.toHaveBeenCalled();
        expect(self.CastAbilityOnPosition).not.toHaveBeenCalled();

        // The tick after that, still inside the window but with no active
        // ability, the bot is free again (a fizzled order must not freeze it).
        installDota(heroes, 11.0);
        agent.think();
        const acted =
            self.MoveToPosition.mock.calls.length > 0 || self.CastAbilityOnPosition.mock.calls.length > 0;
        expect(acted).toBe(true);
    });
});

describe("target memory across brief HUNT excursions", () => {
    afterEach(() => vi.unstubAllGlobals());

    /** Runs the acquire → fire → lose-sight → regain-sight sequence. */
    function reacquireAfter(gapSeconds: number): Hero {
        const self = makeHero(SELF, { origin: { x: 0, y: 0, z: 128 } });
        const enemy = makeHero(ENEMY, { origin: { x: 600, y: 0, z: 128 } });
        const both = new Map([[SELF, self], [ENEMY, enemy]]);
        const alone = new Map([[SELF, self]]);
        const agent = buildAgent({ ...E2E_SMOKE_PROFILE, locateRule: "never" }, new ThreatRegistry(), () => 0.5);

        installDota(both, 10);
        agent.think(); // acquire → target-switch hold-fire
        installDota(both, 10.5);
        agent.think(); // fires
        installDota(alone, 11.5);
        agent.think(); // enemy gone → HUNT

        self.CastAbilityOnPosition.mockClear();
        installDota(both, 11.5 + gapSeconds);
        agent.think(); // same enemy back
        return self;
    }

    it("keeps the target through a short excursion — no repeated hold-fire", () => {
        expect(reacquireAfter(0.5).CastAbilityOnPosition).toHaveBeenCalled();
    });

    it("forgets it after a long one, paying the human target-switch pause again", () => {
        expect(reacquireAfter(5).CastAbilityOnPosition).not.toHaveBeenCalled();
    });
});
