import { afterEach, describe, expect, it, vi } from "vitest";
import { ShopZone } from "../shopZone";

/**
 * Multi-zone ShopZone coverage (map v2, jul07). ShopZone touches a broad Dota
 * API surface (Timers/Entities/particles/units/net tables), so these tests stub
 * the minimal surface poll() reaches and drive one poll via the captured timer
 * callback. The fallback path (no `archer_wars_shop_zone` entities placed) is
 * exercised on purpose — it resolves the two arena-manifest shop points, which
 * is the state the map ships in until the Hammer triggers exist.
 */

type Vec3 = { x: number; y: number; z: number };

interface FakeUnit {
    IsNull: () => boolean;
    SetAbsOrigin: ReturnType<typeof vi.fn>;
    AddNewModifier: ReturnType<typeof vi.fn>;
    SetHullRadius: ReturnType<typeof vi.fn>;
    RemoveSelf: ReturnType<typeof vi.fn>;
}

function makeUnit(): FakeUnit {
    return {
        IsNull: () => false,
        SetAbsOrigin: vi.fn(),
        AddNewModifier: vi.fn(),
        SetHullRadius: vi.fn(),
        RemoveSelf: vi.fn(),
    };
}

interface Counters {
    particles: number;
    units: number;
    netTable: Array<{ key: string; inside: boolean }>;
}

/**
 * Installs the Dota globals ShopZone reaches through. `unitsAt` decides which
 * heroes FindUnitsInRadius returns for a given zone origin (by its x coord), so
 * a test can place a hero inside exactly one of the two fallback zones.
 */
function installDota(
    counters: Counters,
    timer: { cb?: () => number },
    unitsAt: (origin: Vec3) => Array<{ IsRealHero: () => boolean; GetPlayerOwnerID: () => number }>,
): void {
    vi.stubGlobal("IsServer", () => true);
    vi.stubGlobal("Timers", {
        CreateTimer: (_interval: number, cb: () => number) => {
            timer.cb = cb;
            return "timer-1";
        },
        RemoveTimer: vi.fn(),
    });
    // No shop-zone entities placed → resolveShopOrigins() falls back to shopPoints().
    vi.stubGlobal("Entities", { FindByName: () => undefined });
    vi.stubGlobal("Vector", (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z }));
    vi.stubGlobal("GetGroundPosition", (v: Vec3) => v);
    vi.stubGlobal("ParticleManager", {
        CreateParticle: () => {
            counters.particles += 1;
            return counters.particles;
        },
        SetParticleControl: vi.fn(),
    });
    vi.stubGlobal("ParticleAttachment", { CUSTOMORIGIN: 0 });
    vi.stubGlobal("CreateUnitByName", () => {
        counters.units += 1;
        return makeUnit();
    });
    vi.stubGlobal("DotaTeam", { NEUTRALS: 5 });
    vi.stubGlobal("UnitTargetTeam", { BOTH: 3 });
    vi.stubGlobal("UnitTargetType", { HERO: 1 });
    vi.stubGlobal("UnitTargetFlags", { NONE: 0 });
    vi.stubGlobal("FindOrder", { ANY: 0 });
    vi.stubGlobal("FindUnitsInRadius", (_team: number, origin: Vec3) => unitsAt(origin));
    vi.stubGlobal("CustomNetTables", {
        SetTableValue: (_table: string, key: string, value: { insideShopZone: boolean }) => {
            counters.netTable.push({ key, inside: value.insideShopZone });
        },
    });
    vi.stubGlobal("tostring", (v: unknown) => String(v)); // Lua global syncNetTable uses
    vi.stubGlobal("print", () => {
        /* swallow */
    });
}

describe("ShopZone (multi-zone, fallback origins)", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("spawns a marker + structure for BOTH fallback shop points", () => {
        const counters: Counters = { particles: 0, units: 0, netTable: [] };
        const timer: { cb?: () => number } = {};
        installDota(counters, timer, () => []);

        new ShopZone();
        expect(timer.cb).toBeDefined();
        timer.cb!(); // one poll

        // shopPoints() = [center, west mount] → two zones, one of each per zone.
        expect(counters.units).toBe(2);
        expect(counters.particles).toBe(2);
    });

    it("does not respawn structures/markers on a second poll", () => {
        const counters: Counters = { particles: 0, units: 0, netTable: [] };
        const timer: { cb?: () => number } = {};
        installDota(counters, timer, () => []);

        new ShopZone();
        timer.cb!();
        timer.cb!();

        expect(counters.units).toBe(2); // lazily created once per zone, not per poll
        expect(counters.particles).toBe(2);
    });

    it("counts a player inside EITHER zone as inside", () => {
        const counters: Counters = { particles: 0, units: 0, netTable: [] };
        const timer: { cb?: () => number } = {};
        // Hero present only near the west mount shop (x well negative); the
        // center zone (x≈0) returns nobody.
        const westHero = { IsRealHero: () => true, GetPlayerOwnerID: () => 3 };
        installDota(counters, timer, origin => (origin.x < -1000 ? [westHero] : []));

        const zone = new ShopZone();
        timer.cb!();

        // Inside via the west zone alone — union across zones, not center-only.
        expect(zone.isPlayerInside(3 as PlayerID)).toBe(true);
        expect(counters.netTable).toContainEqual({ key: "3", inside: true });
    });

    it("reports a player in NEITHER zone as outside", () => {
        const counters: Counters = { particles: 0, units: 0, netTable: [] };
        const timer: { cb?: () => number } = {};
        installDota(counters, timer, () => []);

        const zone = new ShopZone();
        timer.cb!();

        expect(zone.isPlayerInside(3 as PlayerID)).toBe(false);
    });
});
