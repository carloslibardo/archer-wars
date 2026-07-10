import { describe, expect, it } from "vitest";
import {
    buildCoverageReport,
    coverageLine,
    parseCoverageLine,
    type CoverageEvent,
} from "../validationLedger";

const CATALOGS = {
    classes: ["assault", "sniper", "shadow"],
    abilities: ["archer_arrow", "archer_hook", "archer_fade"],
    items: ["item_archer_ward", "item_burst_gem", "item_dual_arrows"],
};

describe("coverageLine / parseCoverageLine roundtrip", () => {
    it("serializes and parses back to the same event", () => {
        const line = coverageLine("ability", 3, "archer_hook", 42.5);
        const parsed = parseCoverageLine(line);
        expect(parsed).toEqual({ kind: "ability", player: 3, name: "archer_hook", t: 42.5 });
    });

    it("finds a coverage line even behind a log prefix", () => {
        const parsed = parseCoverageLine(`12:34:56 [Server] ${coverageLine("item-bought", 1, "item_burst_gem", 90)}`);
        expect(parsed?.name).toBe("item_burst_gem");
        expect(parsed?.kind).toBe("item-bought");
    });

    it("returns undefined for a non-coverage line", () => {
        expect(parseCoverageLine("[BotEngine] heartbeat: 9/9 alive")).toBeUndefined();
    });
});

describe("buildCoverageReport", () => {
    it("partitions each catalog into observed / missing", () => {
        const events: CoverageEvent[] = [
            { kind: "class", player: 0, name: "assault", t: 1 },
            { kind: "class", player: 1, name: "sniper", t: 2 },
            { kind: "ability", player: 0, name: "archer_arrow", t: 3 },
            { kind: "ability", player: 1, name: "archer_hook", t: 4 },
            { kind: "item-bought", player: 0, name: "item_archer_ward", t: 5 },
            { kind: "item-used", player: 1, name: "item_burst_gem", t: 6 },
        ];
        const report = buildCoverageReport(events, CATALOGS);

        expect(report.classes.observed).toEqual(["assault", "sniper"]);
        expect(report.classes.missing).toEqual(["shadow"]);
        expect(report.abilities.observed).toEqual(["archer_arrow", "archer_hook"]);
        expect(report.abilities.missing).toEqual(["archer_fade"]);
        // bought + used both count toward item coverage (union).
        expect(report.items.observed).toEqual(["item_archer_ward", "item_burst_gem"]);
        expect(report.items.missing).toEqual(["item_dual_arrows"]);
    });

    it("reports zero gaps when every catalog entry is observed", () => {
        const events: CoverageEvent[] = [
            ...CATALOGS.classes.map((name, i) => ({ kind: "class" as const, player: i, name, t: i })),
            ...CATALOGS.abilities.map((name, i) => ({ kind: "ability" as const, player: i, name, t: i })),
            ...CATALOGS.items.map((name, i) => ({ kind: "item-bought" as const, player: i, name, t: i })),
        ];
        const report = buildCoverageReport(events, CATALOGS);
        expect(report.classes.missing).toHaveLength(0);
        expect(report.abilities.missing).toHaveLength(0);
        expect(report.items.missing).toHaveLength(0);
    });

    it("dedupes repeated observations of the same entry", () => {
        const events: CoverageEvent[] = [
            { kind: "ability", player: 0, name: "archer_arrow", t: 1 },
            { kind: "ability", player: 2, name: "archer_arrow", t: 9 },
        ];
        const report = buildCoverageReport(events, CATALOGS);
        expect(report.abilities.observed).toEqual(["archer_arrow"]);
    });
});
