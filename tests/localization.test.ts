// tests/localization.test.ts
//
// Pins the ability-tooltip localization contract (2026-07-05/06 playtest bug
// "hovering skills shows nothing useful"):
//  - every ability a hero can carry has a name + _Description token, in EVERY
//    shipped addon_*.txt (pt-BR clients do not reliably fall back to english
//    for custom games, so all language files must mirror the same token set);
//  - every DOTA_Tooltip_ability_* value-label token points at a real ability
//    and a real AbilityValues key (a typo silently hides the tooltip row);
//  - resource localization files are UTF-16 LE with a BOM (0xFF 0xFE). This is
//    the encoding Dota's KeyValues localization loader (the one that feeds the
//    NATIVE HUD ability tooltips) requires. Earlier UTF-8 attempts both failed:
//    BOM-less non-ASCII nulled every token (commit b42545f), and UTF-8-with-BOM
//    still showed NO tooltip at all — the UTF-8 BOM (0xEF 0xBB 0xBF) is misread
//    as a UTF-16 code unit and corrupts the whole file. The panorama/localization
//    system tolerates UTF-8; this resource/ KV system does not. Custom-UI archer
//    names are hardcoded (localHud.ts / hud.xml) so they masked the load failure,
//    leaving ability tooltips as the only visible casualty (2026-07-06).
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..");
const NPC_DIR = join(ROOT, "game", "scripts", "npc");
const RESOURCE_DIR = join(ROOT, "game", "resource");

type KV = { [key: string]: KV | string };

/** Minimal Valve KV parser: quoted tokens, nested braces, // comments, #base ignored. */
function parseKV(text: string): KV {
    // Strip BOM, comments, and #base includes (the base file's keys are not
    // needed by these assertions — heroes only reference archer_* abilities).
    const src = text
        .replace(/^﻿/, "")
        .split("\n")
        .filter(line => !line.trim().startsWith("#base"))
        .map(line => line.replace(/\/\/.*$/, ""))
        .join("\n");

    const tokens: string[] = [];
    const re = /"((?:[^"\\]|\\.)*)"|([{}])/g;
    for (let m = re.exec(src); m; m = re.exec(src)) tokens.push(m[1] !== undefined ? m[1] : m[2]);

    let i = 0;
    function parseBlock(): KV {
        const out: KV = {};
        while (i < tokens.length && tokens[i] !== "}") {
            const key = tokens[i++];
            if (tokens[i] === "{") {
                i++; // consume "{"
                out[key] = parseBlock();
                i++; // consume "}"
            } else {
                out[key] = tokens[i++];
            }
        }
        return out;
    }
    return parseBlock();
}

const heroesKV = parseKV(readFileSync(join(NPC_DIR, "npc_heroes_custom.txt"), "utf8"));
const abilitiesKV = parseKV(readFileSync(join(NPC_DIR, "npc_abilities_custom.txt"), "utf8"));
const abilities = abilitiesKV["DOTAAbilities"] as KV;
const itemsKV = parseKV(readFileSync(join(NPC_DIR, "npc_items_custom.txt"), "utf8"));
const items = Object.keys(itemsKV["DOTAAbilities"] as KV).filter(k => k.startsWith("item_"));

/** Every ability key referenced by any hero's Ability1..6 slots. */
const heroAbilities = new Set<string>();
for (const hero of Object.values(heroesKV["DOTAHeroes"] as KV)) {
    for (const [key, value] of Object.entries(hero as KV)) {
        if (/^Ability\d$/.test(key) && typeof value === "string") heroAbilities.add(value);
    }
}

const addonFiles = readdirSync(RESOURCE_DIR).filter(f => /^addon_[a-z]+\.txt$/.test(f));

describe("hero ability wiring", () => {
    it("references at least the 6-slot archer kit", () => {
        expect(heroAbilities.size).toBeGreaterThanOrEqual(6);
    });

    it("every hero ability slot points at a defined custom ability", () => {
        for (const name of heroAbilities) {
            expect(abilities[name], `npc_abilities_custom.txt is missing "${name}"`).toBeDefined();
        }
    });
});

describe.each(addonFiles)("%s", file => {
    const raw = readFileSync(join(RESOURCE_DIR, file));
    const text = raw.toString("utf8");
    const kv = parseKV(text.replace(/^﻿/, ""));
    const tokens = (kv["lang"] as KV)["Tokens"] as KV;

    it("is UTF-8 with a BOM (the encoding Source 2 actually ingests — 020ac4a)", () => {
        // History: these files were UTF-16 LE (War3 heritage) and Source 2
        // silently never loaded them — $.Localize returned raw token names
        // and every native tooltip rendered empty. Commit 020ac4a converted
        // them to UTF-8 w/ BOM and the live client immediately localized
        // ('Shoot Arrow' verified in the 2026-07-08 Mac log). This test used
        // to pin UTF-16 — the OPPOSITE of the working encoding.
        expect(raw.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
        expect(raw.subarray(0, 2), `${file}: UTF-16 BOM — Source 2 won't load it`).not.toEqual(
            Buffer.from([0xff, 0xfe]),
        );
    });

    it("has exactly ONE BOM and no stray U+FEFF anywhere (2026-07-07 regression)", () => {
        // Encoding round-trips (printf/iconv edits) have STACKED BOMs before.
        // The KV parser hits the stray U+FEFF garbage before "lang" and drops
        // the whole file — every native tooltip renders empty while a
        // first-bytes-only assertion stays green.
        const withoutBom = text.replace(/^﻿/, "");
        expect(withoutBom.includes("﻿"), `${file}: stray U+FEFF inside file`).toBe(false);
    });

    it("has a name and _Description token for every hero ability", () => {
        for (const name of heroAbilities) {
            expect(tokens[`DOTA_Tooltip_ability_${name}`], `${file}: missing name token for ${name}`).toBeDefined();
            expect(
                tokens[`DOTA_Tooltip_ability_${name}_Description`],
                `${file}: missing _Description token for ${name}`,
            ).toBeDefined();
        }
    });

    it("has a name token for every custom item (upgrade levels and recipes included)", () => {
        for (const name of items) {
            expect(tokens[`DOTA_Tooltip_ability_${name}`], `${file}: missing name token for ${name}`).toBeDefined();
        }
    });

    it("every ability value-label token matches a real AbilityValues key", () => {
        const abilityNames = Object.keys(abilities).sort((a, b) => b.length - a.length); // longest-prefix wins
        for (const token of Object.keys(tokens)) {
            const m = /^DOTA_Tooltip_ability_(archer_.+)$/.exec(token);
            if (!m) continue;
            const rest = m[1];
            const ability = abilityNames.find(a => rest === a || rest.startsWith(`${a}_`));
            expect(ability, `${file}: token ${token} matches no ability in npc_abilities_custom.txt`).toBeDefined();
            const suffix = rest.slice(ability!.length + 1);
            if (suffix === "" || suffix === "Description" || suffix === "Lore") continue;
            const values = ((abilities[ability!] as KV)["AbilityValues"] ?? {}) as KV;
            expect(
                values[suffix],
                `${file}: token ${token} labels AbilityValues key "${suffix}" which ${ability} does not define`,
            ).toBeDefined();
        }
    });

    it("mirrors the exact token set of addon_english.txt", () => {
        const englishKV = parseKV(readFileSync(join(RESOURCE_DIR, "addon_english.txt"), "utf8").replace(/^﻿/, ""));
        const englishTokens = Object.keys(((englishKV["lang"] as KV)["Tokens"] as KV)).sort();
        expect(Object.keys(tokens).sort()).toEqual(englishTokens);
    });
});
