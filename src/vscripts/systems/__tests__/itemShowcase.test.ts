import { describe, it, expect } from "vitest";
import { itemShowcaseCoverageLine } from "../itemShowcase";
import { parseItemShowcaseShownLine } from "../../../../scripts/parse-coverage";

describe("itemShowcaseCoverageLine", () => {
    it("formats a full-coverage line", () => {
        expect(itemShowcaseCoverageLine(20, 20)).toBe("[SHOWCASE] ITEM COVERAGE shown=20/20");
    });
    it("formats a partial-coverage line", () => {
        expect(itemShowcaseCoverageLine(18, 20)).toBe("[SHOWCASE] ITEM COVERAGE shown=18/20");
    });
});

describe("parseItemShowcaseShownLine", () => {
    it("extracts the item internal name from a SHOWN line", () => {
        expect(parseItemShowcaseShownLine("[SHOWCASE] ITEM SHOWN item_phoenix_shortbow (PHOENIX SHORTBOW · Burning Arrow)")).toBe(
            "item_phoenix_shortbow",
        );
    });
    it("ignores skill SHOWN lines (no item_ prefix)", () => {
        expect(parseItemShowcaseShownLine("[SHOWCASE] SHOWN npc_dota_hero_drow_ranger slot1 archer_hook (SHADOW · Hook W)")).toBeUndefined();
    });
    it("ignores unrelated lines", () => {
        expect(parseItemShowcaseShownLine("[QGATE] SUMMARY pass=94 fail=0")).toBeUndefined();
    });
});
