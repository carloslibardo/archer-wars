import { describe, expect, it } from "vitest";
import { fallbackRadii, ringPosition } from "../spawnRing";

describe("ringPosition", () => {
    it("places slot 0 due east of center at the given radius", () => {
        const [x, y] = ringPosition([0, 0], 3000, 0, 10);
        expect(x).toBeCloseTo(3000, 5);
        expect(y).toBeCloseTo(0, 5);
    });

    it("spaces slots evenly around the full circle", () => {
        // Slot 5 of 10 = half turn = due west.
        const [x, y] = ringPosition([0, 0], 3000, 5, 10);
        expect(x).toBeCloseTo(-3000, 5);
        expect(y).toBeCloseTo(0, 5);
    });

    it("offsets from a non-origin center", () => {
        const [x, y] = ringPosition([100, -200], 500, 0, 4);
        expect(x).toBeCloseTo(600, 5);
        expect(y).toBeCloseTo(-200, 5);
    });

    it("keeps every slot exactly radius away from center", () => {
        for (let slot = 0; slot < 10; slot++) {
            const [x, y] = ringPosition([0, 0], 3000, slot, 10);
            expect(Math.sqrt(x * x + y * y)).toBeCloseTo(3000, 5);
        }
    });

    it("gives distinct positions per slot", () => {
        const seen = new Set<string>();
        for (let slot = 0; slot < 10; slot++) {
            const [x, y] = ringPosition([0, 0], 3000, slot, 10);
            seen.add(`${Math.round(x)},${Math.round(y)}`);
        }
        expect(seen.size).toBe(10);
    });
});

describe("fallbackRadii", () => {
    it("starts at the full radius and steps inward to the floor", () => {
        expect(fallbackRadii(3800, 400, 1000)).toEqual([3800, 3400, 3000, 2600, 2200, 1800, 1400, 1000]);
    });

    it("includes the floor even when the step overshoots it", () => {
        expect(fallbackRadii(3000, 900, 1000)).toEqual([3000, 2100, 1200, 1000]);
    });

    it("returns just the radius when it already sits at the floor", () => {
        expect(fallbackRadii(1000, 400, 1000)).toEqual([1000]);
    });
});
