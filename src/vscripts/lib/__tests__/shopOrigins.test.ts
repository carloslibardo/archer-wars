import { describe, expect, it } from "vitest";
import { shopPoints } from "../arenaManifest";
import { chooseShopOrigins, manifestShopOrigins } from "../shopOrigins";

/**
 * Pure half of the shared shop-origin resolver (lib/shopOrigins.ts) — the logic
 * `systems/shopZone.ts` and `bots/perception.ts` used to duplicate. The engine
 * half (Entities.FindByName walk) is unreachable under vitest; everything that
 * decides WHICH set of origins wins is here.
 */
describe("manifestShopOrigins", () => {
    it("mirrors the arena manifest's shop points, in order", () => {
        expect(manifestShopOrigins()).toEqual(shopPoints().map(([x, y]) => ({ x, y })));
    });

    it("returns the two map-v2 shops (center + west)", () => {
        const origins = manifestShopOrigins();
        expect(origins.length).toBe(2);
        expect(origins[0]).toEqual({ x: 0, y: 0 });
        expect(origins[1].x).toBeLessThan(0); // the west shop
    });
});

describe("chooseShopOrigins", () => {
    const entities = [{ x: 100, y: 200 }];
    const fallback = [{ x: 0, y: 0 }, { x: -3000, y: 1000 }];

    it("prefers placed entities and flags the source", () => {
        expect(chooseShopOrigins(entities, fallback)).toEqual({ origins: entities, fromEntities: true });
    });

    it("falls back to the manifest when no entity is placed", () => {
        expect(chooseShopOrigins([], fallback)).toEqual({ origins: fallback, fromEntities: false });
    });

    it("returns a copy — mutating the result never edits the caller's array", () => {
        const result = chooseShopOrigins(entities, fallback);
        result.origins.push({ x: 9, y: 9 });
        expect(entities.length).toBe(1);
    });

    it("reports fromEntities=false when both sets are empty (no shop at all)", () => {
        expect(chooseShopOrigins([], [])).toEqual({ origins: [], fromEntities: false });
    });
});
