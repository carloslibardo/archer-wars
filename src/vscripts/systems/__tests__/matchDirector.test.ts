import { describe, expect, it } from "vitest";
import {
    focusPoint,
    pickFocus,
    resolveDirectorFocus,
    COMBAT_ACTIVE_WINDOW_S,
    type FocusHero,
} from "../matchDirector";

describe("pickFocus", () => {
    it("returns undefined for an empty roster", () => {
        expect(pickFocus([], undefined, 10)).toBeUndefined();
    });

    it("focuses the killer within the post-kill window", () => {
        const heroes = [
            { playerId: 1, x: 0, y: 0 },
            { playerId: 2, x: 5000, y: 5000 }, // far away, would never win on cluster density
        ];
        // Kill landed 1s ago, window is 2.5s — killer (1) still gets focus even
        // though it has no nearby allies and 2 is off on its own.
        expect(pickFocus(heroes, { playerId: 1, at: 9 }, 10)).toBe(1);
    });

    it("falls through to cluster density once the kill window elapses", () => {
        const heroes = [
            { playerId: 1, x: 0, y: 0 }, // killer, isolated
            { playerId: 2, x: 5000, y: 0 },
            { playerId: 3, x: 5100, y: 0 }, // 2 and 3 are a cluster, within radius of each other
        ];
        // Kill landed 5s ago, well past the 2.5s window.
        expect(pickFocus(heroes, { playerId: 1, at: 5 }, 10)).toBe(2);
    });

    it("falls through to cluster density when no kill has landed yet", () => {
        const heroes = [
            { playerId: 4, x: 0, y: 0 },
            { playerId: 2, x: 5000, y: 0 },
            { playerId: 3, x: 5100, y: 0 },
        ];
        expect(pickFocus(heroes, undefined, 10)).toBe(2);
    });

    it("ties break to the lowest playerId", () => {
        // Two disjoint pairs, each hero has exactly 1 neighbor in range —
        // lowest playerId (2) must win the tie.
        const heroes = [
            { playerId: 5, x: 0, y: 0 },
            { playerId: 6, x: 100, y: 0 },
            { playerId: 2, x: 5000, y: 0 },
            { playerId: 3, x: 5100, y: 0 },
        ];
        expect(pickFocus(heroes, undefined, 10)).toBe(2);
    });

    it("falls through to cluster density when the credited killer is dead (not in roster)", () => {
        const heroes = [
            { playerId: 2, x: 5000, y: 0 },
            { playerId: 3, x: 5100, y: 0 },
            { playerId: 9, x: 0, y: 0 }, // isolated
        ];
        // playerId 1 (the killer) died itself in the meantime and is absent
        // from the alive roster — must not crash, must fall through.
        expect(pickFocus(heroes, { playerId: 1, at: 9.5 }, 10)).toBe(2);
    });
});

describe("focusPoint", () => {
    it("returns undefined when the focus hero is absent", () => {
        expect(focusPoint([{ playerId: 2, x: 0, y: 0 }], 99, 1000)).toBeUndefined();
    });

    it("returns the focus hero's own position when nobody is nearby", () => {
        const heroes = [
            { playerId: 1, x: 300, y: -200 },
            { playerId: 2, x: 5000, y: 5000 }, // far outside radius
        ];
        expect(focusPoint(heroes, 1, 1000)).toEqual({ x: 300, y: -200 });
    });

    it("averages the focus hero with its in-radius cluster (frames the skirmish)", () => {
        const heroes = [
            { playerId: 1, x: 0, y: 0 },
            { playerId: 2, x: 300, y: 0 },
            { playerId: 3, x: 0, y: 300 },
            { playerId: 4, x: 9000, y: 9000 }, // far away, excluded
        ];
        // centroid of (0,0),(300,0),(0,300) = (100,100)
        expect(focusPoint(heroes, 1, 1000)).toEqual({ x: 100, y: 100 });
    });
});

describe("pickFocus — combat activity", () => {
    it("prefers a lone actively-casting hero over a bigger idle cluster", () => {
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: false, lastCombatAt: 0 },
            { playerId: 1, x: 100, y: 0, casting: false, lastCombatAt: 0 },
            { playerId: 2, x: 5000, y: 5000, casting: true, lastCombatAt: 0 },
        ];
        expect(pickFocus(heroes, undefined, 100)).toBe(2);
    });

    it("prefers a hero in recent combat over one idle beyond the window", () => {
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: false, lastCombatAt: 100 },
            { playerId: 1, x: 5000, y: 0, casting: false, lastCombatAt: 0 },
        ];
        expect(pickFocus(heroes, undefined, 100.5)).toBe(0);
    });

    it("among several active heroes, frames the densest fight (unique winner)", () => {
        const now = 100;
        // Tight radius so only p1 sees BOTH neighbours (p0 and p2 are >r apart);
        // p1 is the unique densest node -> chosen over the lone p3.
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: true, lastCombatAt: now },
            { playerId: 1, x: 300, y: 0, casting: true, lastCombatAt: now },
            { playerId: 2, x: 600, y: 0, casting: true, lastCombatAt: now },
            { playerId: 3, x: 9000, y: 9000, casting: true, lastCombatAt: now },
        ];
        expect(pickFocus(heroes, undefined, now, 400)).toBe(1);
    });

    it("falls back to the full roster when nobody is active", () => {
        const heroes: FocusHero[] = [
            { playerId: 3, x: 0, y: 0, casting: false, lastCombatAt: 0 },
            { playerId: 5, x: 100, y: 0, casting: false, lastCombatAt: 0 },
        ];
        expect(pickFocus(heroes, undefined, 999)).toBe(3);
    });

    it("kill-snap still wins over activity within the kill window", () => {
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0, casting: true, lastCombatAt: 100 },
            { playerId: 7, x: 5000, y: 0, casting: false, lastCombatAt: 0 },
        ];
        expect(pickFocus(heroes, { playerId: 7, at: 99 }, 100)).toBe(7);
    });

    it("exposes the active-window constant", () => {
        expect(COMBAT_ACTIVE_WINDOW_S).toBe(5);
    });
});

describe("resolveDirectorFocus (follow mode, spec 2026-07-14)", () => {
    it("returns the follow target verbatim, ignoring clusters and kills", () => {
        const heroes: FocusHero[] = [
            { playerId: 0, x: 0, y: 0 },
            { playerId: 1, x: 100, y: 0 }, // 0 and 1 are the densest cluster
            { playerId: 7, x: 9000, y: 9000 }, // lone follow target far away
        ];
        // Even with a fresh kill credited to someone else, follow wins.
        expect(resolveDirectorFocus(7, heroes, { playerId: 0, at: 100 }, 100)).toBe(7);
    });

    it("falls back to pickFocus when no follow target (undefined)", () => {
        const heroes: FocusHero[] = [
            { playerId: 4, x: 0, y: 0 },
            { playerId: 2, x: 5000, y: 0 },
            { playerId: 3, x: 5100, y: 0 },
        ];
        expect(resolveDirectorFocus(undefined, heroes, undefined, 10)).toBe(
            pickFocus(heroes, undefined, 10),
        );
    });
});
