// Localization file contract — pinned after the 2026-07-08 root cause:
// the loc files were UTF-16LE (War3 heritage) and Source 2 NEVER ingested
// them into the client dictionary. $.Localize("#DOTA_Tooltip_ability_…")
// returned the literal token in the headless smoke (AW-DIAG probe), which
// is why the NATIVE ability/item tooltip layer rendered nothing addon-wide
// and every custom tooltip fell back to empty text. Source 2 addon loc
// files must be UTF-8; keep a single UTF-8 BOM and never let an edit
// re-introduce UTF-16 or a second BOM (the 2026-07-06 stacked-BOM incident).
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const GAME_DIR = join(__dirname, "..", "..", "..", "..", "game");
const RESOURCE_DIR = join(GAME_DIR, "resource");
const NPC_DIR = join(GAME_DIR, "scripts", "npc");
const LOC_FILES = ["addon_english.txt", "addon_brazilian.txt"];

/**
 * Top-level block names inside a Valve KV file's single root block — i.e. the
 * custom ability/item/unit names. Deliberately a hand-rolled scan rather than a
 * KV parser: these files are small, and the only structure needed is "quoted
 * key at depth 1". Comments and quoted values are skipped.
 */
function topLevelKeys(kvText: string): string[] {
    const keys: string[] = [];
    let depth = 0;
    for (const rawLine of kvText.split("\n")) {
        const line = rawLine.trim();
        if (!line || line.startsWith("//") || line.startsWith("#")) continue;
        const nameMatch = /^"([^"]+)"\s*$/.exec(line);
        if (nameMatch && depth === 1) keys.push(nameMatch[1]);
        for (const ch of line) {
            if (ch === "{") depth++;
            else if (ch === "}") depth--;
        }
    }
    return keys;
}

function readNpcKeys(file: string): string[] {
    return topLevelKeys(readFileSync(join(NPC_DIR, file), "utf-8"));
}

// Recipes are shop plumbing: they need a title token but no description row.
/**
 * `DOTA_Tooltip_ability_<ability>_<AbilityValues key>` tokens implied by
 * npc_abilities_custom.txt — the label shown next to each number in the native
 * tooltip. Walks the file tracking the enclosing ability and whether we are
 * inside its AbilityValues block.
 */
function abilityValueKeys(): string[] {
    const text = readFileSync(join(NPC_DIR, "npc_abilities_custom.txt"), "utf-8");
    const tokens: string[] = [];
    let depth = 0;
    let ability = "";
    let valuesDepth = -1;
    for (const rawLine of text.split("\n")) {
        const line = rawLine.trim();
        if (!line || line.startsWith("//") || line.startsWith("#")) continue;
        const bare = /^"([^"]+)"\s*$/.exec(line);
        if (bare) {
            if (depth === 1) ability = bare[1];
            else if (depth === 2 && bare[1] === "AbilityValues") valuesDepth = 3;
        } else if (valuesDepth === depth) {
            const pair = /^"([^"]+)"\s+"/.exec(line);
            if (pair) tokens.push(`DOTA_Tooltip_ability_${ability}_${pair[1]}`);
        }
        for (const ch of line) {
            if (ch === "{") depth++;
            else if (ch === "}") {
                depth--;
                if (depth < valuesDepth) valuesDepth = -1;
            }
        }
    }
    return tokens;
}

const ABILITY_NAMES = readNpcKeys("npc_abilities_custom.txt");
const ITEM_NAMES = readNpcKeys("npc_items_custom.txt");
const UNIT_NAMES = readNpcKeys("npc_units_custom.txt");

describe.each(LOC_FILES)("%s", file => {
    const raw = readFileSync(join(RESOURCE_DIR, file));

    it("is UTF-8 with a single leading BOM (NOT UTF-16)", () => {
        expect(raw.subarray(0, 2)).not.toEqual(Buffer.from([0xff, 0xfe])); // UTF-16LE BOM
        expect(raw.subarray(0, 2)).not.toEqual(Buffer.from([0xfe, 0xff])); // UTF-16BE BOM
        expect(raw.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf])); // UTF-8 BOM
        // No stray BOM re-appended mid-file (stacked-BOM incident guard).
        expect(raw.indexOf(Buffer.from([0xef, 0xbb, 0xbf]), 3)).toBe(-1);
        // Decodes cleanly as UTF-8.
        expect(() => new TextDecoder("utf-8", { fatal: true }).decode(raw)).not.toThrow();
    });

    it("has the KV lang/Tokens structure with ability tooltip keys", () => {
        const text = raw.toString("utf-8").slice(1); // drop BOM char
        const meaningful = text.split("\n").filter(l => l.trim() && !l.trim().startsWith("//"));
        expect(meaningful[0].trim()).toBe('"lang"');
        expect(text).toContain('"Tokens"');
        expect(text.match(/DOTA_Tooltip_ability_/g)?.length ?? 0).toBeGreaterThan(50);
        // Balanced braces outside quoted strings — a truncated/corrupt file
        // silently drops every token after the break.
        let balance = 0;
        let inQuote = false;
        let prev = "";
        for (const ch of text) {
            if (ch === '"' && prev !== "\\") inQuote = !inQuote;
            if (!inQuote) {
                if (ch === "{") balance++;
                else if (ch === "}") balance--;
            }
            prev = ch;
        }
        expect(balance).toBe(0);
        expect(inQuote).toBe(false);
    });

    // Cross-reference against the KV files: a custom ability/item/unit with no
    // token renders its RAW "#DOTA_Tooltip_ability_…" / "#NPC_…" name in game.
    // Both languages are checked — pt-BR clients do not reliably fall back to
    // addon_english for custom games (see this file's header + the brazilian
    // file's). Adding a KV entry without its tokens fails here.
    describe("localization cross-reference vs game/scripts/npc", () => {
        const text = raw.toString("utf-8").slice(1);
        const defined = new Set<string>();
        for (const m of text.matchAll(/^\s*"([^"]+)"\s+"/gm)) defined.add(m[1]);

        it("sanity: the KV scan actually found the custom definitions", () => {
            expect(ABILITY_NAMES).toContain("archer_arrow");
            expect(ABILITY_NAMES.length).toBeGreaterThan(10);
            expect(ITEM_NAMES).toContain("item_archer_ward");
            expect(ITEM_NAMES.length).toBeGreaterThan(15);
            expect(UNIT_NAMES).toContain("npc_archer_ward");
        });

        it.each(ABILITY_NAMES)("ability %s has title + description tokens", name => {
            expect(defined.has(`DOTA_Tooltip_ability_${name}`)).toBe(true);
            expect(defined.has(`DOTA_Tooltip_ability_${name}_Description`)).toBe(true);
        });

        it.each(ITEM_NAMES)("item %s has a title token", name => {
            expect(defined.has(`DOTA_Tooltip_ability_${name}`)).toBe(true);
            // Recipes are shop plumbing — a title is enough; everything else
            // needs the description row the shop tooltip renders.
            if (!name.startsWith("item_recipe_")) {
                expect(defined.has(`DOTA_Tooltip_ability_${name}_Description`)).toBe(true);
            }
        });

        it.each(UNIT_NAMES)("unit %s has a name token", name => {
            expect(defined.has(name)).toBe(true);
        });

        // Every AbilityValues key needs its own row token or the native tooltip
        // hides that number entirely (the 2026-07-08 "empty numbers" class of
        // bug). Scoped to abilities: item values are inlined into the item
        // descriptions, not rendered as native value rows.
        const abilityValueRows = abilityValueKeys();
        it.each(abilityValueRows)("ability value row %s has a label token", token => {
            expect(defined.has(token)).toBe(true);
        });
    });
});
