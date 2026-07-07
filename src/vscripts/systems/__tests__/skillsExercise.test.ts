import { afterEach, describe, expect, it, vi } from "vitest";
import { SkillsExercise } from "../skillsExercise";

/**
 * Engine-boundary coverage for the e2e skills exerciser: queue build from a
 * hero's live ability slots, cast dispatch per behavior kind, cooldown-based
 * PASS verdicts, and the retry->FAIL path for casts that never release
 * (exactly the windup-cancel class of bug the harness exists to catch).
 */

interface FakeAbility {
    name: string;
    level: number;
    cooldown: number;
    castable: boolean;
    IsNull: () => boolean;
    GetAbilityName: () => string;
    GetLevel: () => number;
    SetLevel: (l: number) => void;
    GetCooldownTimeRemaining: () => number;
    IsFullyCastable: () => boolean;
}

function makeAbility(name: string): FakeAbility {
    const ability: FakeAbility = {
        name,
        level: name === "archer_arrow" ? 1 : 0,
        cooldown: 0,
        castable: true,
        IsNull: () => false,
        GetAbilityName: () => name,
        GetLevel: () => ability.level,
        SetLevel: (l: number) => {
            ability.level = l;
        },
        GetCooldownTimeRemaining: () => ability.cooldown,
        IsFullyCastable: () => ability.castable,
    };
    return ability;
}

function makeHero(id: number, abilityNames: string[], opts: { castsRelease?: boolean } = {}) {
    const abilities = abilityNames.map(makeAbility);
    const release = (ability: FakeAbility) => {
        if (opts.castsRelease ?? true) ability.cooldown = 1.5;
    };
    const findAbility = (target: unknown): FakeAbility | undefined =>
        abilities.find(a => a === target || a.name === target);
    return {
        IsNull: () => false,
        IsAlive: () => true,
        GetUnitName: () => `npc_dota_hero_${id}`,
        GetAbsOrigin: () => ({ x: 100 * id, y: 0, z: 128 }),
        GetMaxHealth: () => 1000,
        SetHealth: vi.fn(),
        GetAbilityByIndex: (slot: number) => abilities[slot],
        FindAbilityByName: (name: string) => findAbility(name),
        FindItemInInventory: () => undefined,
        AddItemByName: (name: string) => {
            const item = makeAbility(name);
            abilities.push(item);
            return item;
        },
        GiveMana: vi.fn(),
        CastAbilityNoTarget: vi.fn((ability: FakeAbility) => release(findAbility(ability)!)),
        CastAbilityOnPosition: vi.fn((_pos: unknown, ability: FakeAbility) => release(findAbility(ability)!)),
        CastAbilityOnTarget: vi.fn((_t: unknown, ability: FakeAbility) => release(findAbility(ability)!)),
    };
}

type Hero = ReturnType<typeof makeHero>;

/** Installs globals + a manual-pump Timers stub; returns tick pump + print log. */
function install(heroes: Map<number, Hero>) {
    const timers: Array<() => number | undefined> = [];
    const printed: string[] = [];
    vi.stubGlobal("Timers", {
        CreateTimer: (_delay: number, cb: () => number | undefined) => {
            timers.push(cb);
        },
    });
    vi.stubGlobal("PlayerResource", {
        GetSelectedHeroEntity: (id: number) => heroes.get(id),
        GetPlayer: () => undefined,
        IsValidPlayerID: (id: number) => heroes.has(id),
    });
    vi.stubGlobal("HeroList", { GetHeroCount: () => 0, GetHero: () => undefined });
    vi.stubGlobal("Vector", (x = 0, y = 0, z = 0) => ({ x, y, z }));
    vi.stubGlobal("RandomVector", (len: number) => ({ x: len, y: 0, z: 0 }));
    vi.stubGlobal("GetGroundPosition", (v: unknown) => v);
    vi.stubGlobal("FindClearSpaceForUnit", vi.fn());
    vi.stubGlobal("print", (msg: string) => printed.push(String(msg)));
    const pump = (maxTicks = 500) => {
        for (let i = 0; i < maxTicks; i++) {
            const cb = timers[timers.length - 1];
            if (!cb) return;
            if (cb() === undefined) return;
        }
        throw new Error("exercise never finished");
    };
    return { pump, printed };
}

const KIT = ["archer_arrow", "archer_spread_shot", "archer_locate", "archer_fade", "archer_scout_bird", "archer_holy_arrow"];

describe("SkillsExercise", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("passes every ability and item when casts release (cooldown starts)", () => {
        const heroes = new Map([
            [0, makeHero(0, KIT)],
            [1, makeHero(1, KIT)],
        ]);
        const { pump, printed } = install(heroes);
        new SkillsExercise([0 as PlayerID, 1 as PlayerID]).start();
        pump();
        // 6 abilities x 2 bots + 6 active items on bot 0
        expect(printed).toContain("[SKILLS] SUMMARY pass=18 fail=0");
        expect(printed).toContain("[SKILLS] done");
    });

    it("levels unleveled abilities before casting", () => {
        const hero = makeHero(0, KIT);
        const heroes = new Map([[0, hero]]);
        const { pump } = install(heroes);
        new SkillsExercise([0 as PlayerID]).start();
        pump();
        const ult = hero.FindAbilityByName("archer_holy_arrow")!;
        expect(ult.GetLevel()).toBeGreaterThanOrEqual(1);
    });

    it("fails a cast that never releases, after retries (windup-cancel regression)", () => {
        const hero = makeHero(0, ["archer_arrow"], { castsRelease: false });
        const heroes = new Map([[0, hero]]);
        const { pump, printed } = install(heroes);
        new SkillsExercise([0 as PlayerID]).start();
        pump();
        const summary = printed.find(l => l.includes("[SKILLS] SUMMARY"));
        expect(summary).toMatch(/fail=[1-9]/);
        expect(printed.some(l => l.includes("[SKILLS] FAIL") && l.includes("archer_arrow"))).toBe(true);
    });
});
