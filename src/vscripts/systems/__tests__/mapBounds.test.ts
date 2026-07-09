import { describe, expect, it } from "vitest";
import { ARENA, MAX_PLAY_RADIUS, clampToArena } from "../../lib/arenaManifest";

describe("clampToArena", () => {
    it("leaves in-bounds points untouched", () => {
        const r = clampToArena([100, 200]);
        expect(r.clamped).toBe(false);
        expect(r.x).toBe(100);
        expect(r.y).toBe(200);
    });
    it("pulls an out-of-bounds point onto the box edge", () => {
        const r = clampToArena([MAX_PLAY_RADIUS + 2000, 0]);
        expect(r.clamped).toBe(true);
        expect(Math.round(r.x)).toBe(MAX_PLAY_RADIUS);
        expect(Math.round(r.y)).toBe(0);
    });
    it("clamps each axis independently on a diagonal point (box, not circle)", () => {
        const r = clampToArena([9000, 9000]);
        expect(r.clamped).toBe(true);
        expect(Math.round(r.x)).toBe(MAX_PLAY_RADIUS);
        expect(Math.round(r.y)).toBe(MAX_PLAY_RADIUS);
    });
    it("snaps a hero past the box edge back onto the box", () => {
        const c = clampToArena([ARENA.play.halfWidth + 300, 100]);
        expect(c.clamped).toBe(true);
        expect(c.x).toBeCloseTo(ARENA.play.halfWidth);
    });
});
