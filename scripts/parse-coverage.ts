/**
 * Mac-side coverage report for a validation recording (spec 001, US2).
 *
 * Reads a captured console.log, extracts the `[COVERAGE]` event stream the
 * in-engine validationLedger printed, and cross-references it against the
 * canonical catalogs (7 classes / 13 abilities / 19 items + fused artifact) to
 * emit a coverage table + an EXPLICIT gap list (spec FR-007: no silent
 * omission). Writes `coverage.md` next to the log.
 *
 *   bun run scripts/parse-coverage.ts <console.log> [more-console.log ...]
 *
 * Multiple logs are UNIONED — pass the engine-drive match log (organic buys +
 * combat casts) together with the `archer_wars_e2e_skills` log (SkillsExercise:
 * every ability force-leveled + cast + verified released, plus every active item
 * cast). The two-layer proof (spec 001 US2 organic recording + US3 deterministic
 * backstop) then reports as one union.
 *
 * Besides the in-engine `[COVERAGE]` stream, this also ingests `[SKILLS] PASS`
 * lines: a PASS is a REAL cast that the exerciser verified released (cooldown
 * started / charge consumed), so it counts as an ability observed — or, for an
 * `item_*` active, an item used. Force-leveling an ult to cast it is legitimate
 * (the ability's real code runs); no effect is faked.
 *
 * Catalog ids are imported from source (heroPick / itemCatalog) so the report
 * can't drift from the game; the 13 abilities are the KV set
 * (game/scripts/npc/npc_abilities_custom.txt) — kept here with a source note.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { buildCoverageReport, parseCoverageLine, type CoverageEvent } from "../src/vscripts/systems/validationLedger";
import { evaluateShowcaseRun } from "./showcaseVerdict";
import { ALLOWED_ARCHER_HEROES, TIER_LOCKED_HERO_LIST } from "../src/vscripts/systems/heroPick";
import { SHOP_ITEMS } from "../src/vscripts/lib/itemCatalog";
import { ELEMENTAL_BOW_ITEM } from "../src/vscripts/lib/elementalBow";

const CLASSES: readonly string[] = [...ALLOWED_ARCHER_HEROES, ...TIER_LOCKED_HERO_LIST];

// Source of truth: game/scripts/npc/npc_abilities_custom.txt + abilities/*.ts.
const ABILITIES: readonly string[] = [
    "archer_arrow",
    "archer_spread_shot",
    "archer_sniper_shot",
    "archer_hook",
    "archer_explosive_arrow",
    "archer_spread_shot_volley",
    "archer_sniper_shot_deadeye",
    "archer_locate",
    "archer_fade",
    "archer_scout_bird",
    "archer_detonate",
    "archer_holy_arrow",
    "archer_grapple_volley",
];

const ITEMS: readonly string[] = [...SHOP_ITEMS.map(i => i.internalName), ELEMENTAL_BOW_ITEM];

/**
 * A `[SKILLS] PASS pN <class> <name> (<detail>)` line is a verified real cast.
 * Maps to an ability observed (`archer_*`) or an item used (`item_*`).
 */
function parseSkillsPassLine(line: string): CoverageEvent | undefined {
    const marker = line.indexOf("[SKILLS] PASS ");
    if (marker < 0) return undefined;
    const rest = line.slice(marker + "[SKILLS] PASS ".length).trim();
    const tokens = rest.split(/\s+/);
    // tokens: [ "p<id>", "<class>", "<name>", "(detail...)" ]
    if (tokens.length < 3) return undefined;
    const player = Number(tokens[0].replace(/^p/, "")) || 0;
    const name = tokens[2];
    if (name.startsWith("archer_")) return { kind: "ability", player, name, t: 0 };
    if (name.startsWith("item_")) return { kind: "item-used", player, name, t: 0 };
    return undefined;
}

/**
 * Parses a `[SHOWCASE] SHOWN <hero> slot<N> <ability> (...)` line (spec 002)
 * into a distinct `hero#slotN` cell key, or undefined if not a SHOWN line.
 * The showcase covers all 42 class×slot cells; counting distinct keys verifies
 * "no gaps" without watching the video (spec 002 SC-002).
 */
export function parseShowcaseShownLine(line: string): string | undefined {
    const marker = line.indexOf("[SHOWCASE] SHOWN ");
    if (marker < 0) return undefined;
    const rest = line.slice(marker + "[SHOWCASE] SHOWN ".length).trim();
    const tokens = rest.split(/\s+/);
    // tokens: [ "<hero>", "slot<N>", "<ability>", "(label...)" ]
    if (tokens.length < 2) return undefined;
    const hero = tokens[0];
    const slot = tokens[1];
    if (!hero || !slot.startsWith("slot")) return undefined;
    return `${hero}#${slot}`;
}

/**
 * Parses a `[SHOWCASE] ITEM SHOWN <internalName> (<label>)` line (spec 002 US3)
 * into the item internal name, or undefined if not an ITEM SHOWN line.
 */
export function parseItemShowcaseShownLine(line: string): string | undefined {
    const marker = line.indexOf("[SHOWCASE] ITEM SHOWN ");
    if (marker < 0) return undefined;
    const rest = line.slice(marker + "[SHOWCASE] ITEM SHOWN ".length).trim();
    const name = rest.split(/\s+/)[0];
    return name && name.startsWith("item_") ? name : undefined;
}

/** Item-showcase coverage tally + report block (spec 002 US3). 20 = 19 catalog + fused bow. */
function itemShowcaseReport(logPaths: readonly string[]): string | undefined {
    const items = new Set<string>();
    const procsLanded = new Set<string>();
    const procsMissing = new Set<string>();
    for (const logPath of logPaths) {
        for (const line of readFileSync(logPath, "utf8").split("\n")) {
            const name = parseItemShowcaseShownLine(line);
            if (name) items.add(name);
            const proc = line.indexOf("[SHOWCASE] ITEM PROC ");
            if (proc >= 0) {
                const rest = line.slice(proc + "[SHOWCASE] ITEM PROC ".length).trim().split(/\s+/);
                const [pname, status] = rest;
                if (pname) (status === "landed" ? procsLanded : procsMissing).add(pname);
            }
        }
    }
    if (items.size === 0) return undefined; // no item showcase log present
    const TOTAL = 20;
    const verdict = items.size === TOTAL ? "PASS" : "FAIL";
    const procVerdict = procsMissing.size === 0 && procsLanded.size > 0 ? "PASS" : procsLanded.size === 0 ? "N/A" : "FAIL";
    return [
        "## Item Showcase (spec 002 US3)",
        "",
        `- Distinct items shown on camera: ${items.size}/${TOTAL}`,
        `- All items shown: ${verdict}`,
        `- Elemental/proc modifiers landed: ${[...procsLanded].sort().join(", ") || "none"}`,
        procsMissing.size > 0 ? `- Proc MISSING: ${[...procsMissing].sort().join(", ")}` : "- Proc MISSING: none",
        `- Proc landing: ${procVerdict}`,
        "",
    ].join("\n");
}

/** Showcase 42-cell coverage tally + report block (spec 002). */
function showcaseReport(logPaths: readonly string[]): string | undefined {
    const cells = new Set<string>();
    for (const logPath of logPaths) {
        for (const line of readFileSync(logPath, "utf8").split("\n")) {
            const cell = parseShowcaseShownLine(line);
            if (cell) cells.add(cell);
        }
    }
    if (cells.size === 0) return undefined; // no showcase log present
    const TOTAL = 42;
    const verdict = cells.size === TOTAL ? "PASS" : "FAIL";
    return [
        "## Skill Showcase (spec 002 SC-002)",
        "",
        `- Distinct class×slot cells shown: ${cells.size}/${TOTAL}`,
        `- SC-002 all 42 cells: ${verdict}`,
        "",
    ].join("\n");
}

function main(): void {
    const logPaths = process.argv.slice(2);
    if (logPaths.length === 0) {
        console.error("usage: bun run scripts/parse-coverage.ts <console.log> [more-console.log ...]");
        process.exit(2);
    }
    const events: CoverageEvent[] = [];
    for (const logPath of logPaths) {
        const text = readFileSync(logPath, "utf8");
        for (const line of text.split("\n")) {
            const e = parseCoverageLine(line) ?? parseSkillsPassLine(line);
            if (e) events.push(e);
        }
    }
    const logPath = logPaths[0];

    const report = buildCoverageReport(events, { classes: CLASSES, abilities: ABILITIES, items: ITEMS });
    const buys = events.filter(e => e.kind === "item-bought");
    const distinctBought = new Set(buys.map(e => e.name));

    const section = (title: string, s: { observed: string[]; missing: string[] }, total: number): string => {
        const lines = [
            `### ${title}: ${s.observed.length}/${total}`,
            "",
            ...s.observed.map(n => `- [x] ${n}`),
            ...s.missing.map(n => `- [ ] ${n}  ← GAP`),
            "",
        ];
        return lines.join("\n");
    };

    const md = [
        `# Coverage Report — validation recording`,
        "",
        `Source: ${logPaths.map(p => `\`${p}\``).join(", ")}`,
        `Coverage events parsed: ${events.length}`,
        "",
        `- Item purchases (bought events): ${buys.length} total, ${distinctBought.size} distinct item ids`,
        "",
        section("Classes", report.classes, CLASSES.length),
        section("Abilities", report.abilities, ABILITIES.length),
        section("Items", report.items, ITEMS.length),
        "## Thresholds (spec 001 SC-001/SC-002)",
        "",
        `- SC-001 buys > 0 & ≥5 distinct: ${buys.length > 0 && distinctBought.size >= 5 ? "PASS" : "FAIL"} (${distinctBought.size} distinct)`,
        `- SC-002 classes 7/7: ${report.classes.observed.length === CLASSES.length ? "PASS" : "FAIL"} (${report.classes.observed.length}/7)`,
        `- SC-002 abilities ≥12/13: ${report.abilities.observed.length >= 12 ? "PASS" : "FAIL"} (${report.abilities.observed.length}/13)`,
        `- SC-002 items ≥12/19: ${report.items.observed.length >= 12 ? "PASS" : "FAIL"} (${report.items.observed.length}/${ITEMS.length})`,
        "",
        showcaseReport(logPaths) ?? "",
        itemShowcaseReport(logPaths) ?? "",
    ].join("\n");

    // Spec 003 machine verdict — only for showcase logs; exit code drives the
    // pipeline (0 PASS / 1 FAIL / 2 HANG per contracts/log-markers.md). A PASS
    // is still subordinate to frame review (FR-008).
    const allLines = logPaths.flatMap(p => readFileSync(p, "utf8").split("\n"));
    const verdict = allLines.some(l => l.includes("[SHOWCASE] begin")) ? evaluateShowcaseRun(allLines) : undefined;
    const verdictBlock = verdict
        ? [
              "## Run Verdict (spec 003)",
              "",
              `- Verdict: **${verdict.verdict}**`,
              ...verdict.reasons.map(r => `- ${r}`),
              "- Reminder: PASS here is necessary, not sufficient — frame review is the acceptance gate.",
              "",
          ].join("\n")
        : "";

    const outPath = join(dirname(logPath), "coverage.md");
    writeFileSync(outPath, md + verdictBlock);
    console.log(md + verdictBlock);
    console.log(`\nwrote ${outPath}`);
    if (verdict) process.exit(verdict.verdict === "PASS" ? 0 : verdict.verdict === "FAIL" ? 1 : 2);
}

// Guarded so vitest can import the pure parsers without running the CLI.
if (import.meta.main) main();
