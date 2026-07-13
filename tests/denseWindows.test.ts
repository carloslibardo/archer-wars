import { describe, expect, it } from "vitest";
import { DENSE_LEAD_S, DENSE_WINDOW_S, evaluateDenseWindows, parseRecordStart } from "../scripts/denseWindows";

const RESULT = ["aw showcase triggered", "RECORD START 2026-07-12 19:00:03", "showcase done"];

const CONSOLE = [
    "07/12 19:00:20 [VScript] [SHOWCASE] begin — 42 class×slot casts across 7 class(es)",
    "07/12 19:02:32 [VScript] [SHOWCASE] ITEM SHOWN item_phoenix_shortbow (PHOENIX SHORTBOW · Burning Arrow)",
    "07/12 19:02:35 [VScript] [SHOWCASE] ITEM SHOWN item_jotnar_warbow (JÖTNAR'S WARBOW · Frost Arrow)",
    "07/12 19:02:38 [VScript] [SHOWCASE] ITEM SHOWN item_raiju_longbow (RAIJU'S LONGBOW · Lightning Arrow)",
    "07/12 19:02:42 [VScript] [SHOWCASE] ITEM SHOWN item_elemental_bow (ELEMENTAL BOW · Elemental Arrow (fused))",
    "07/12 19:02:45 [VScript] [SHOWCASE] ITEM SHOWN item_burst_gem (BURST GEM · Burst Speed)",
    "07/12 19:02:47 [VScript] [SHOWCASE] ITEM SHOWN item_eagle_eye (EAGLE EYE · True Sight)",
];

describe("parseRecordStart", () => {
    it("parses the RECORD START line", () => {
        expect(parseRecordStart(RESULT)).toEqual({ year: 2026, month: 7, day: 12, hour: 19, minute: 0, second: 3 });
    });
    it("tolerates BOM/CR noise around the line", () => {
        expect(parseRecordStart(["﻿RECORD START 2026-07-12 19:00:03\r"])).toBeTruthy();
    });
    it("returns undefined when absent", () => {
        expect(parseRecordStart(["showcase done"])).toBeUndefined();
    });
});

describe("evaluateDenseWindows", () => {
    it("emits one window per bow, first occurrence, lead-adjusted", () => {
        const windows = evaluateDenseWindows(RESULT, CONSOLE);
        expect(windows.map(w => w.label)).toEqual([
            "item_phoenix_shortbow",
            "item_jotnar_warbow",
            "item_raiju_longbow",
            "item_elemental_bow",
        ]);
        // phoenix: 19:02:32 − 19:00:03 = 149 s minus 1 s lead.
        expect(windows[0]).toEqual({ label: "item_phoenix_shortbow", startSec: 149 - DENSE_LEAD_S, durSec: DENSE_WINDOW_S });
        expect(windows[3].startSec).toBe(159 - DENSE_LEAD_S);
    });

    it("uses the FIRST occurrence when a bow appears twice (solo + fuse chain)", () => {
        const dup = [...CONSOLE, "07/12 19:03:10 [VScript] [SHOWCASE] ITEM SHOWN item_phoenix_shortbow (PHOENIX SHORTBOW · Burning Arrow)"];
        const windows = evaluateDenseWindows(RESULT, dup);
        expect(windows.filter(w => w.label === "item_phoenix_shortbow")).toHaveLength(1);
        expect(windows[0].startSec).toBe(148);
    });

    it("clamps a negative start to 0", () => {
        const early = ["RECORD START 2026-07-12 19:02:32"];
        const windows = evaluateDenseWindows(early, CONSOLE.slice(0, 2));
        expect(windows[0].startSec).toBe(0);
    });

    it("returns [] when RECORD START is missing", () => {
        expect(evaluateDenseWindows(["showcase done"], CONSOLE)).toEqual([]);
    });

    it("ignores non-bow items (no eagle eye / burst gem windows)", () => {
        const labels = evaluateDenseWindows(RESULT, CONSOLE).map(w => w.label);
        expect(labels).not.toContain("item_eagle_eye");
        expect(labels).not.toContain("item_burst_gem");
    });
});
