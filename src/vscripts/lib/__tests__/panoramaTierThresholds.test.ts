// The tier-unlock thresholds shown on the class-select cards are DUPLICATED in
// three places that cannot import each other:
//   1. src/vscripts/common/progression.ts        — the authority (TS, TSTL + Convex)
//   2. src/panorama/classSelect.ts TIER_CARDS    — panorama is loaded as a plain
//      script by hud.xml, so an `import` would emit an ES module the panorama JS
//      host cannot resolve (and src/panorama/tsconfig.json's rootDir excludes
//      src/vscripts anyway)
//   3. content/panorama/layout/custom_game/hud.xml lock labels — static XML text
//
// (3) is now rewritten at runtime from (2), so this test pins (2) against (1):
// bump a threshold in progression.ts and forget the card table, and CI fails
// instead of players seeing "Unlock at Gold — 200 lifetime kills" on a card the
// server unlocks at a different number.
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

import { TIERS, TIER_LOCKED_HEROES } from "../../common/progression";

const CLASS_SELECT = join(__dirname, "..", "..", "..", "panorama", "classSelect.ts");

interface CardEntry {
    panelId: string;
    heroName: string;
    tierName: string;
    atKills: number;
}

/** Parse the TIER_CARDS object literal out of the panorama source. */
function parseTierCards(): CardEntry[] {
    const source = readFileSync(CLASS_SELECT, "utf-8");
    const entries: CardEntry[] = [];
    const line = /(\w+):\s*\{\s*heroName:\s*"([^"]+)",\s*tierName:\s*"([^"]+)",\s*atKills:\s*(\d+)/g;
    for (const m of source.matchAll(line)) {
        entries.push({ panelId: m[1], heroName: m[2], tierName: m[3], atKills: Number(m[4]) });
    }
    return entries;
}

describe("panorama class-select tier thresholds", () => {
    const cards = parseTierCards();

    it("parses one card per tier-locked hero", () => {
        expect(cards.length).toBe(Object.keys(TIER_LOCKED_HEROES).length);
        expect(cards.map(c => c.heroName).sort()).toEqual(Object.keys(TIER_LOCKED_HEROES).sort());
    });

    it.each(Object.keys(TIER_LOCKED_HEROES))("%s card matches progression.ts", heroName => {
        const tierName = TIER_LOCKED_HEROES[heroName];
        const tier = TIERS.find(t => t.name === tierName);
        expect(tier).toBeDefined();

        const card = cards.find(c => c.heroName === heroName);
        expect(card).toBeDefined();
        expect(card!.tierName).toBe(tierName);
        expect(card!.atKills).toBe(tier!.minKills);
    });
});
