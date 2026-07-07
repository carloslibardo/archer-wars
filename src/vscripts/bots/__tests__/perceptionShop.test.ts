import { describe, expect, it } from "vitest";
import { shopPoints } from "../../lib/arenaManifest";
import { nearestShopPos } from "../perception";
import { vec } from "../vec";

/**
 * Nearest-shop selection (map v2, jul07): a bot heading to shop must beeline to
 * whichever of the two shops (plateau center + west mount top) is closest, not
 * always the center. `nearestShopPos` is the pure selector `Perception` feeds
 * with the resolved shop origins; here we drive it with the REAL manifest shop
 * points so the geometry — not a hand-picked pair — is what's under test.
 */
describe("nearestShopPos", () => {
    // shopPoints() returns arena Vec2 tuples; convert to the bot {x,y} Vec2.
    const points = shopPoints().map(([x, y]) => vec(x, y));
    const center = points[0]; // (0, 0)
    const west = points[1]; // mount 2 top ≈ (-3423.9, 1112.5)

    it("picks the center shop when the bot is near the plateau", () => {
        expect(nearestShopPos(vec(200, 0), points)).toEqual(center);
        expect(nearestShopPos(vec(0, 500), points)).toEqual(center);
    });

    it("picks the west mount shop when the bot is out west", () => {
        expect(nearestShopPos(vec(-3400, 1100), points)).toEqual(west);
        expect(nearestShopPos(vec(-3000, 1500), points)).toEqual(west);
    });

    it("returns the sole origin when only one shop exists", () => {
        expect(nearestShopPos(vec(9999, 9999), [center])).toEqual(center);
    });
});
