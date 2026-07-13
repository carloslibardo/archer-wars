import { describe, it, expect } from "vitest";
import { evaluateShowcaseRun, parseHeartbeatLine } from "../scripts/showcaseVerdict";

/** Builds a minimal healthy spec-003 log: 42 skill cells, 20 items, fuse chain. */
function healthyLog(): string[] {
    const lines: string[] = ["[SHOWCASE] begin — 42 class×slot casts across 7 class(es)"];
    const heroes = ["windrunner", "mirana", "drow_ranger", "clinkz", "hoodwink", "medusa", "sniper"];
    let t = 0;
    const beat = () => lines.push(`[SHOWCASE] HEARTBEAT t=${(t += 5)}`);
    beat();
    for (const h of heroes) {
        for (let slot = 0; slot < 6; slot++) {
            lines.push(`[SHOWCASE] SHOWN npc_dota_hero_${h} slot${slot} archer_arrow (CLASS · Ability Q)`);
            beat();
        }
    }
    lines.push("[SHOWCASE] COVERAGE shown=42/42");
    lines.push("[SHOWCASE] skills done");
    lines.push("[SHOWCASE] item begin — 20 item(s)");
    const items = [
        "item_phoenix_shortbow",
        "item_jotnar_warbow",
        "item_raiju_longbow",
        "item_elemental_bow",
        "item_burst_gem",
        "item_pull_gem",
        "item_swap_gem",
        "item_sacrificial_gem",
        "item_vision_gem",
        "item_archer_ward",
        "item_dual_arrows",
        "item_astral_compass",
        "item_reinforced_bow",
        "item_marksmans_luck",
        "item_lifesteal_mask",
        "item_mana_siphon",
        "item_elven_boots",
        "item_welling_boots",
        "item_enchanted_boots",
        "item_eagle_eye",
    ];
    for (const item of items) {
        if (item === "item_elemental_bow") lines.push("[SHOWCASE] ITEM FUSED");
        lines.push(`[SHOWCASE] ITEM SHOWN ${item} (NAME · effect)`);
        lines.push(`[SHOWCASE] ITEM PROC ${item} landed (modifier_x)`);
        beat();
    }
    lines.push("[SHOWCASE] ITEM COVERAGE shown=20/20");
    lines.push("[SHOWCASE] item done");
    lines.push("[SHOWCASE] done");
    return lines;
}

describe("parseHeartbeatLine", () => {
    it("extracts the game time", () => {
        expect(parseHeartbeatLine("[SHOWCASE] HEARTBEAT t=42.5")).toBe(42.5);
    });
    it("ignores unrelated lines", () => {
        expect(parseHeartbeatLine("[SHOWCASE] begin — 42")).toBeUndefined();
    });
});

describe("evaluateShowcaseRun", () => {
    it("passes a healthy full run", () => {
        const v = evaluateShowcaseRun(healthyLog());
        expect(v.reasons).toEqual([]);
        expect(v.verdict).toBe("PASS");
    });

    it("passes a spec-004 log where solo bow steps duplicate the chain's SHOWN lines (distinct-name counting)", () => {
        // Spec 004 prepends 3 solo bow windows, so phoenix/jotnar/raiju each
        // print ITEM SHOWN twice (23 steps, 20 distinct). The verdict must
        // count DISTINCT names — duplicates are not extra or missing items.
        const lines = healthyLog();
        const itemBegin = lines.findIndex(l => l.includes("item begin"));
        const solos = [
            "[SHOWCASE] ITEM SHOWN item_phoenix_shortbow (NAME · effect)",
            "[SHOWCASE] ITEM PROC item_phoenix_shortbow landed (modifier_burning_arrow)",
            "[SHOWCASE] ITEM SHOWN item_jotnar_warbow (NAME · effect)",
            "[SHOWCASE] ITEM PROC item_jotnar_warbow landed (modifier_frost_arrow)",
            "[SHOWCASE] ITEM SHOWN item_raiju_longbow (NAME · effect)",
            "[SHOWCASE] ITEM PROC item_raiju_longbow landed (modifier_lightning_arrow)",
        ];
        lines.splice(itemBegin + 1, 0, ...solos);
        const v = evaluateShowcaseRun(lines);
        expect(v.reasons).toEqual([]);
        expect(v.verdict).toBe("PASS");
    });

    it("HANGs on a truncated log (begin but no done) — the f8de6bf freeze shape", () => {
        const v = evaluateShowcaseRun(["[SHOWCASE] begin — 42 class×slot casts across 7 class(es)"]);
        expect(v.verdict).toBe("HANG");
    });

    it("HANGs when heartbeats are missing entirely", () => {
        const lines = healthyLog().filter(l => !l.includes("HEARTBEAT"));
        expect(evaluateShowcaseRun(lines).verdict).toBe("HANG");
    });

    it("HANGs on a frozen game clock (non-increasing heartbeat)", () => {
        const lines = healthyLog().map(l => (l.includes("HEARTBEAT") ? "[SHOWCASE] HEARTBEAT t=10" : l));
        expect(evaluateShowcaseRun(lines).verdict).toBe("HANG");
    });

    it("HANGs on a heartbeat gap over 15 game seconds", () => {
        const lines = healthyLog().filter(l => !l.includes("HEARTBEAT"));
        lines.splice(1, 0, "[SHOWCASE] HEARTBEAT t=5", "[SHOWCASE] HEARTBEAT t=50");
        expect(evaluateShowcaseRun(lines).verdict).toBe("HANG");
    });

    it("FAILs when a skill cell is missing", () => {
        const lines = healthyLog().filter(l => !l.includes("slot3 archer_arrow") || !l.includes("sniper"));
        const v = evaluateShowcaseRun(lines);
        expect(v.verdict).toBe("FAIL");
        expect(v.reasons.join(" ")).toContain("41/42");
    });

    it("FAILs when an item is missing", () => {
        const lines = healthyLog().filter(l => !l.includes("ITEM SHOWN item_eagle_eye"));
        const v = evaluateShowcaseRun(lines);
        expect(v.verdict).toBe("FAIL");
        expect(v.reasons.join(" ")).toContain("19/20");
    });

    it("FAILs on any PROC MISSING", () => {
        const lines = healthyLog().map(l =>
            l === "[SHOWCASE] ITEM PROC item_raiju_longbow landed (modifier_x)"
                ? "[SHOWCASE] ITEM PROC item_raiju_longbow MISSING (modifier_x)"
                : l,
        );
        const v = evaluateShowcaseRun(lines);
        expect(v.verdict).toBe("FAIL");
        expect(v.reasons.join(" ")).toContain("item_raiju_longbow");
    });

    it("FAILs when ITEM FUSED is absent", () => {
        const lines = healthyLog().filter(l => l !== "[SHOWCASE] ITEM FUSED");
        expect(evaluateShowcaseRun(lines).verdict).toBe("FAIL");
    });

    it("FAILs when the burst gem shows before the fuse", () => {
        const lines = healthyLog();
        const fused = lines.indexOf("[SHOWCASE] ITEM FUSED");
        const burst = lines.findIndex(l => l.includes("ITEM SHOWN item_burst_gem"));
        [lines[fused], lines[burst]] = [lines[burst], lines[fused]];
        expect(evaluateShowcaseRun(lines).verdict).toBe("FAIL");
    });

    it("FAILs (not HANG) when there is no begin marker at all", () => {
        expect(evaluateShowcaseRun(["[QGATE] SUMMARY pass=94 fail=0"]).verdict).toBe("FAIL");
    });
});
