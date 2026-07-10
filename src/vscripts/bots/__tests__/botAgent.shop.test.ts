import { afterEach, describe, expect, it, vi } from "vitest";
import { BotAgent } from "../botAgent";
import { DIFFICULTY_TIERS } from "../difficulty";
import { Perception } from "../perception";
import { personaFor } from "../persona";
import { threatRegistry } from "../threatRegistrySingleton";
import { SAFE_SHOP_BAND, shouldCommitToShop } from "../shopBrain";
import type { ShopZone } from "../../systems/shopZone";

/**
 * Shop-commitment coverage (spec 001, US1). Two layers:
 *  - PURE shouldCommitToShop: the decision that fixes the hot-FFA thrash
 *    (Cause B) — a funded bot commits to shop even with a distant enemy, stays
 *    committed on the respawn beeline, but never breaks off toward a NEAR enemy.
 *  - INTEGRATION via think(): a bot standing in the shop zone with gold buys
 *    through the injected purchase callback (the seam real matches point at
 *    systems/shopPurchase.onBuyRequest so the fused-bow merge fires).
 */

describe("shouldCommitToShop (pure)", () => {
    it("commits when funded and the nearest enemy is beyond the safe band", () => {
        expect(
            shouldCommitToShop({
                hasGold: true,
                insideShopZone: false,
                shopOnRespawn: false,
                nearestEnemyDist: SAFE_SHOP_BAND + 100,
            }),
        ).toBe(true);
    });

    it("stays committed on the respawn beeline even with a near enemy", () => {
        expect(
            shouldCommitToShop({
                hasGold: true,
                insideShopZone: false,
                shopOnRespawn: true,
                nearestEnemyDist: 300,
            }),
        ).toBe(true);
    });

    it("does NOT break off toward the shop when the nearest enemy is close", () => {
        expect(
            shouldCommitToShop({
                hasGold: true,
                insideShopZone: false,
                shopOnRespawn: false,
                nearestEnemyDist: 300,
            }),
        ).toBe(false);
    });

    it("commits with no enemy visible (classic safe shop)", () => {
        expect(
            shouldCommitToShop({
                hasGold: true,
                insideShopZone: false,
                shopOnRespawn: false,
                nearestEnemyDist: undefined,
            }),
        ).toBe(true);
    });

    it("commits once inside the zone regardless of enemies", () => {
        expect(
            shouldCommitToShop({
                hasGold: true,
                insideShopZone: true,
                shopOnRespawn: false,
                nearestEnemyDist: 100,
            }),
        ).toBe(true);
    });

    it("never shops without the gold for the next item", () => {
        expect(
            shouldCommitToShop({
                hasGold: false,
                insideShopZone: true,
                shopOnRespawn: true,
                nearestEnemyDist: undefined,
            }),
        ).toBe(false);
    });
});

// ---- integration via think() ------------------------------------------

type Vec3 = { x: number; y: number; z: number };

function makeHero(id: number, opts: { origin?: Vec3; alive?: boolean } = {}) {
    const origin = opts.origin ?? { x: 100 * id, y: 0, z: 128 };
    return {
        IsNull: () => false,
        IsAlive: () => opts.alive ?? true,
        GetAbsOrigin: () => origin,
        GetHealthPercent: () => 100,
        GetMaxMana: () => 300,
        GetMana: () => 300,
        GetUnitName: () => "npc_dota_hero_windrunner",
        GetPlayerOwnerID: () => id,
        GetTeamNumber: () => id + 2,
        entindex: () => 100 + id,
        CanEntityBeSeenByMyTeam: () => true,
        FindAbilityByName: (name: string) => ({
            IsFullyCastable: () => name === "archer_arrow",
            GetSpecialValueFor: () => 900,
        }),
        FindItemInInventory: () => undefined,
        GetItemInSlot: () => undefined,
        GetCurrentActiveAbility: () => undefined,
        MoveToPosition: vi.fn(),
        CastAbilityNoTarget: vi.fn(),
        CastAbilityOnPosition: vi.fn(),
        AddItemByName: vi.fn(),
    };
}
type Hero = ReturnType<typeof makeHero>;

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
    vi.stubGlobal("print", () => undefined);
}

const SELF_ID = 0;

describe("BotAgent buys through the injected purchase seam", () => {
    afterEach(() => vi.unstubAllGlobals());

    it("in the shop zone with gold, routes the buy to the injected callback and clears the respawn flag", () => {
        const self = makeHero(SELF_ID);
        installDota(new Map([[SELF_ID, self]]), new Map([[SELF_ID, 5000]]), 10);
        const purchase = vi.fn();
        const insideZone = { isPlayerInside: () => true } as unknown as ShopZone;
        // validation tier → first item is item_archer_ward (100g).
        const params = { ...DIFFICULTY_TIERS.unfair, shoppingTier: "validation" as const };
        const agent = new BotAgent(
            SELF_ID as PlayerID,
            params,
            personaFor(SELF_ID),
            new Perception(threatRegistry),
            insideZone,
            () => 0.5,
            () => true,
            purchase,
        );

        agent.think();

        expect(purchase).toHaveBeenCalledTimes(1);
        expect(purchase.mock.calls[0][0]).toBe(SELF_ID);
        expect(purchase.mock.calls[0][1].itemName).toBe("item_archer_ward");
        // The direct-buy fallback must NOT have run (no double-spend / double-add).
        expect(self.AddItemByName).not.toHaveBeenCalled();
    });

    it("does not buy when broke, even standing in the zone", () => {
        const self = makeHero(SELF_ID);
        installDota(new Map([[SELF_ID, self]]), new Map([[SELF_ID, 10]]), 10);
        const purchase = vi.fn();
        const insideZone = { isPlayerInside: () => true } as unknown as ShopZone;
        const params = { ...DIFFICULTY_TIERS.unfair, shoppingTier: "validation" as const };
        const agent = new BotAgent(
            SELF_ID as PlayerID,
            params,
            personaFor(SELF_ID),
            new Perception(threatRegistry),
            insideZone,
            () => 0.5,
            () => true,
            purchase,
        );

        agent.think();
        expect(purchase).not.toHaveBeenCalled();
    });
});
