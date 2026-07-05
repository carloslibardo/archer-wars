// tests/progression.test.ts
import { describe, expect, it } from "vitest";
import {
    TIERS,
    TIER_LOCKED_HEROES,
    tierForKills,
    unlockedClassesFor,
    nextTierProgress,
    scoreFor,
} from "../src/vscripts/common/progression";

describe("tierForKills", () => {
    it("maps thresholds exactly", () => {
        expect(tierForKills(0)).toBe("Wood");
        expect(tierForKills(24)).toBe("Wood");
        expect(tierForKills(25)).toBe("Bronze");
        expect(tierForKills(74)).toBe("Bronze");
        expect(tierForKills(75)).toBe("Silver");
        expect(tierForKills(200)).toBe("Gold");
        expect(tierForKills(499)).toBe("Gold");
        expect(tierForKills(500)).toBe("Diamond");
        expect(tierForKills(9999)).toBe("Diamond");
    });
});

describe("unlockedClassesFor", () => {
    it("Wood unlocks nothing extra", () => {
        expect(unlockedClassesFor(0)).toEqual([]);
    });
    it("Bronze unlocks ranger", () => {
        expect(unlockedClassesFor(25)).toEqual(["npc_dota_hero_hoodwink"]);
    });
    it("Diamond unlocks all three", () => {
        expect(unlockedClassesFor(500).sort()).toEqual([
            "npc_dota_hero_hoodwink", // Ranger
            "npc_dota_hero_medusa", // Trapper
            "npc_dota_hero_sniper", // Deadeye
        ]);
    });
});

describe("nextTierProgress", () => {
    it("Wood -> Bronze at 25", () => {
        expect(nextTierProgress(10)).toEqual({ next: "Bronze", atKills: 25 });
    });
    it("Diamond has no next", () => {
        expect(nextTierProgress(500)).toBeUndefined();
    });
});

describe("scoreFor", () => {
    it("kills + 10*wins", () => {
        expect(scoreFor(37, 3)).toBe(67);
    });
});

describe("data integrity", () => {
    it("TIERS ascend strictly", () => {
        for (let i = 1; i < TIERS.length; i++) {
            expect(TIERS[i].minKills).toBeGreaterThan(TIERS[i - 1].minKills);
        }
    });
    it("locked heroes reference real tiers", () => {
        const names = TIERS.map(t => t.name);
        for (const tier of Object.values(TIER_LOCKED_HEROES)) {
            expect(names).toContain(tier);
        }
    });
});
