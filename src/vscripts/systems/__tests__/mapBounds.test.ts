import { describe, expect, it } from "vitest";
import { MAX_PLAY_RADIUS, clampToArena } from "../../lib/arenaManifest";

describe("clampToArena", () => {
    it("leaves in-bounds points untouched", () => {
        const r = clampToArena([100, 200]);
        expect(r.clamped).toBe(false);
        expect(r.x).toBe(100);
        expect(r.y).toBe(200);
    });
    it("pulls an out-of-bounds point onto the boundary circle", () => {
        const r = clampToArena([MAX_PLAY_RADIUS + 2000, 0]);
        expect(r.clamped).toBe(true);
        expect(Math.round(r.x)).toBe(MAX_PLAY_RADIUS);
        expect(Math.round(r.y)).toBe(0);
    });
    it("preserves direction when clamping a diagonal point", () => {
        const r = clampToArena([9000, 9000]);
        expect(r.clamped).toBe(true);
        expect(Math.round(Math.sqrt(r.x * r.x + r.y * r.y))).toBe(MAX_PLAY_RADIUS);
        expect(Math.round(r.x)).toBe(Math.round(r.y)); // 45° preserved
    });
});
