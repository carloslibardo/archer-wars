import { describe, expect, it } from "vitest";
import { corridorLanes, firstClearSpawn, spawnCandidates } from "../spawnClearance";
import { fallbackRadii } from "../spawnRing";
import type { Vec2 } from "../arenaManifest";

const CENTER: Vec2 = [0, 0];

describe("spawnCandidates", () => {
    it("pairs each radius with an inward escape target on the same radial", () => {
        const cands = spawnCandidates(CENTER, [3800, 3000], 0, 10, 2600);
        expect(cands).toHaveLength(2);
        // Slot 0 is due east: pos.x = radius, escape target.x = escape radius.
        expect(cands[0].pos[0]).toBeCloseTo(3800, 5);
        expect(cands[0].pos[1]).toBeCloseTo(0, 5);
        expect(cands[0].target[0]).toBeCloseTo(2600, 5);
        expect(cands[0].target[1]).toBeCloseTo(0, 5);
    });

    it("clamps the escape target to the slot radius once the slot is already inside it", () => {
        // radius 2200 < escapeRadius 2600 -> target == pos (already escaped).
        const [c] = spawnCandidates(CENTER, [2200], 0, 10, 2600);
        expect(c.target[0]).toBeCloseTo(c.pos[0], 5);
        expect(c.target[1]).toBeCloseTo(c.pos[1], 5);
    });

    it("keeps every candidate's escape target on its slot's radial (angle preserved)", () => {
        for (let slot = 0; slot < 10; slot++) {
            const [c] = spawnCandidates(CENTER, [3800], slot, 10, 2600);
            const angPos = Math.atan2(c.pos[1], c.pos[0]);
            const angTgt = Math.atan2(c.target[1], c.target[0]);
            expect(Math.cos(angPos - angTgt)).toBeCloseTo(1, 6);
            expect(Math.sqrt(c.target[0] ** 2 + c.target[1] ** 2)).toBeCloseTo(2600, 4);
        }
    });
});

describe("corridorLanes", () => {
    it("returns [] when the endpoints coincide (already escaped)", () => {
        expect(corridorLanes([2600, 0], [2600, 0], 96, 140)).toEqual([]);
    });

    it("samples inward toward the target, ending at the target", () => {
        const lanes = corridorLanes([3800, 0], [2600, 0], 100, 0);
        // 1200u / 100 = 12 groups; last on-line point is the target.
        expect(lanes).toHaveLength(12);
        const lastOnLine = lanes[lanes.length - 1][0];
        expect(lastOnLine[0]).toBeCloseTo(2600, 5);
        expect(lastOnLine[1]).toBeCloseTo(0, 5);
    });

    it("offsets left/right perpendicular to travel by `lateral`", () => {
        // Travel due west (-x): perpendicular is the y axis.
        const [group] = corridorLanes([3800, 0], [2600, 0], 2000, 140);
        const [onLine, left, right] = group;
        expect(onLine[1]).toBeCloseTo(0, 5);
        expect(Math.abs(left[1] - right[1])).toBeCloseTo(280, 5); // 2 * lateral
        expect(left[0]).toBeCloseTo(onLine[0], 5); // no along-track drift
    });
});

describe("firstClearSpawn", () => {
    const radii = fallbackRadii(3800, 400, 1000);

    it("takes the outer ring when its corridor is clear", () => {
        const cands = spawnCandidates(CENTER, radii, 0, 10, 2600);
        const chosen = firstClearSpawn(cands, 96, 140, () => true);
        expect(chosen?.radius).toBe(3800);
    });

    it("falls inward past a belt that walls the outer radii on all three lanes", () => {
        const cands = spawnCandidates(CENTER, radii, 0, 10, 2600);
        // Model the forest belt: every point with center-distance in [3120,4180]
        // is treed (blocked on-line AND both lateral offsets).
        const isClear = (p: Vec2): boolean => {
            const r = Math.sqrt(p[0] ** 2 + p[1] ** 2);
            return r < 3120 || r > 4180;
        };
        const chosen = firstClearSpawn(cands, 96, 140, isClear);
        // 3800 and 3400 corridors cross the belt -> blocked; 3000's escape
        // target (2600) lane is short and below the belt -> first to clear.
        expect(chosen?.radius).toBe(3000);
    });

    it("passes a candidate when a lone tree only blocks the on-line lane (sidestep)", () => {
        const cands = spawnCandidates(CENTER, [3800], 0, 10, 2600);
        // Block a thin on-line strip (|y|<10) but leave the lateral offsets open.
        const isClear = (p: Vec2): boolean => Math.abs(p[1]) > 10;
        const chosen = firstClearSpawn(cands, 96, 140, isClear);
        expect(chosen?.radius).toBe(3800);
    });

    it("accepts an inner candidate whose corridor is empty (already in the open annulus)", () => {
        // Escape radius 2600 clamps the 2600 candidate's target onto itself ->
        // empty corridor -> it clears regardless of the predicate. This is the
        // intended graceful last resort: the open annulus between the ruin ring
        // and the forest belt, better than a stuck outer ring or crowded center.
        const cands = spawnCandidates(CENTER, radii, 0, 10, 2600);
        const chosen = firstClearSpawn(cands, 96, 140, () => false);
        expect(chosen?.radius).toBe(2600);
    });

    it("returns undefined when every corridor is non-empty and blocked", () => {
        // Escape radius below the floor -> every candidate has a real corridor.
        const cands = spawnCandidates(CENTER, radii, 0, 10, 500);
        const chosen = firstClearSpawn(cands, 96, 140, () => false);
        expect(chosen).toBeUndefined();
    });
});
