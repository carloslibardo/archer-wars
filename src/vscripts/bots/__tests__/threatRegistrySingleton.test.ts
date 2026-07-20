import { afterEach, describe, expect, it, vi } from "vitest";
import { ArrowThreatRecord } from "../arrowTracker";
import { assessThreat } from "../dodge";
import { threatRegistry, trackArrowLaunch } from "../threatRegistrySingleton";

/**
 * Tracked arrows must carry the TERRAIN-ADJUSTED flight distance, not the
 * ability's nominal "range". Every launch site runs `terrainLaunchAdjust`,
 * which shortens a shot that would fly into a ruin/cliff — registering the
 * nominal range instead made bots perceive (and dodge) an arrow that in fact
 * stops at the wall, i.e. a phantom threat behind cover.
 */

const NOMINAL_RANGE = 1500;
const SPECIALS: Record<string, number> = { speed: 1000, range: NOMINAL_RANGE };

function fakeAbility() {
    return { GetSpecialValueFor: (k: string) => SPECIALS[k] } as unknown as CDOTABaseAbility;
}

function fakeCaster(playerId: number) {
    return { GetPlayerOwnerID: () => playerId } as unknown as CDOTA_BaseNPC;
}

function launch(distance?: number): ArrowThreatRecord {
    trackArrowLaunch({
        ability: fakeAbility(),
        caster: fakeCaster(1),
        abilityName: "archer_arrow",
        origin: { x: 0, y: 0, z: 0 } as Vector,
        dir: { x: 1, y: 0, z: 0 } as Vector,
        radius: 70,
        speed: 1000,
        distance,
    });
    const live = threatRegistry.live();
    return live[live.length - 1] as ArrowThreatRecord;
}

describe("trackArrowLaunch distance override", () => {
    afterEach(() => {
        threatRegistry.prune(1e9); // drop everything this file tracked
        vi.unstubAllGlobals();
    });

    it("falls back to the ability's nominal range when no override is given", () => {
        vi.stubGlobal("GameRules", { GetGameTime: () => 0 });
        expect(launch().distance).toBe(NOMINAL_RANGE);
    });

    it("records the terrain-adjusted flight distance when given", () => {
        vi.stubGlobal("GameRules", { GetGameTime: () => 0 });
        expect(launch(400).distance).toBe(400);
    });

    it("a wall-shortened arrow is no longer a threat past where it lands", () => {
        vi.stubGlobal("GameRules", { GetGameTime: () => 0 });
        // Bot stands 800 units down the arrow's line: inside the NOMINAL 1500
        // range (so the old record flagged a dodge) but past the 400-unit
        // terrain-adjusted flight, which stops at the ruin between them.
        const selfPos = { x: 800, y: 0 };

        const phantom = launch(); // nominal range — the buggy record
        expect(assessThreat(phantom, selfPos, 0)).toBeDefined();

        const real = launch(400); // terrain-adjusted — lands short
        expect(assessThreat(real, selfPos, 0)).toBeUndefined();
    });
});
