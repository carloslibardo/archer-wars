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

const RESOURCE_DIR = join(__dirname, "..", "..", "..", "..", "game", "resource");
const LOC_FILES = ["addon_english.txt", "addon_brazilian.txt"];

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
});
