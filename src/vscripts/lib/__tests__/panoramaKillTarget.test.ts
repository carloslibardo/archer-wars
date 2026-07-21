// The kill target is owned by `src/vscripts/GameMode.ts` (KILLS_TO_WIN) and can
// be LOWERED at runtime by the e2e convar `archer_wars_e2e_kills` — so the HUD
// must read the effective value, not carry its own copy. Panorama files are
// loaded as plain scripts by hud.xml and cannot `import` the constant, so the
// server publishes it on the `archer_wars_rules` net table and the panels read
// it from there, keeping only a fallback literal for "table not published yet".
//
// This test pins the three ways that plumbing can rot:
//   1. a panel's fallback drifting away from GameMode.ts's KILLS_TO_WIN,
//   2. a panel going back to a hardcoded target (no net-table read),
//   3. hud.xml re-baking a kill number into the two labels the panels rewrite.
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";

const ROOT = join(__dirname, "..", "..", "..", "..");
const GAME_MODE = join(ROOT, "src", "vscripts", "GameMode.ts");
const KILLBOARD = join(ROOT, "src", "panorama", "killboard.ts");
const LOCAL_HUD = join(ROOT, "src", "panorama", "localHud.ts");
const CLASS_SELECT = join(ROOT, "src", "panorama", "classSelect.ts");
const LOADING_SCREEN = join(ROOT, "src", "panorama", "loadingScreen.ts");
const HUD_XML = join(ROOT, "content", "panorama", "layout", "custom_game", "hud.xml");

function read(path: string): string {
    return readFileSync(path, "utf-8");
}

/** The authoritative default win threshold, parsed out of GameMode.ts. */
function serverKillsToWin(): number {
    const match = /const KILLS_TO_WIN = (\d+);/.exec(read(GAME_MODE));
    expect(match).not.toBeNull();
    return Number(match![1]);
}

function panelFallback(path: string): number {
    const match = /const DEFAULT_KILLS_TO_WIN = (\d+);/.exec(read(path));
    expect(match).not.toBeNull();
    return Number(match![1]);
}

describe("panorama kill target", () => {
    it("killboard's fallback matches GameMode's KILLS_TO_WIN", () => {
        expect(panelFallback(KILLBOARD)).toBe(serverKillsToWin());
    });

    it("localHud's fallback matches GameMode's KILLS_TO_WIN", () => {
        expect(panelFallback(LOCAL_HUD)).toBe(serverKillsToWin());
    });

    it("both panels read the effective target from the archer_wars_rules net table", () => {
        for (const path of [KILLBOARD, LOCAL_HUD]) {
            const source = read(path);
            expect(source).toContain('CustomNetTables.GetTableValue("archer_wars_rules", "match")');
            expect(source).toContain('CustomNetTables.SubscribeNetTableListener("archer_wars_rules"');
        }
    });

    it("hud.xml bakes no kill number into the labels the panels rewrite", () => {
        const xml = read(HUD_XML);
        for (const id of ["KillboardTitle", "LocalHudKills"]) {
            const line = xml.split("\n").find(l => l.includes(`id="${id}"`));
            expect(line, `no <Label id="${id}"> in hud.xml`).toBeDefined();
            const text = /text="([^"]*)"/.exec(line!)?.[1] ?? "";
            expect(text, `${id} must not hardcode a kill target`).not.toMatch(/\d/);
        }
    });

    it("archer_wars_rules is registered as a custom net table", () => {
        const kv = read(join(ROOT, "game", "scripts", "custom_net_tables.txt"));
        expect(kv).toContain('"archer_wars_rules"');
    });

    // The two prose labels ARE runtime-driven now (classSelect.ts rewrites
    // #ClassSelectSubtitle, loadingScreen.ts rewrites #LoadingTagline, both off
    // archer_wars_rules) — but their XML text= survives as the pre-net-table
    // fallback, so it still has to state the right number. Both checks below
    // must hold: the fallback prose matches KILLS_TO_WIN, AND the panels
    // actually read the effective value.
    it("static fallback prose stating the win condition matches KILLS_TO_WIN", () => {
        const target = serverKillsToWin();
        const xml = read(HUD_XML);
        const prose = xml.split("\n").filter(line => /First to \d+ kills/.test(line));
        expect(prose.length, "expected the ClassSelect subtitle + LoadingScreen tagline").toBe(2);
        for (const line of prose) {
            const stated = Number(/First to (\d+) kills/.exec(line)![1]);
            expect(stated, `hud.xml prose says ${stated}, GameMode.ts says ${target}`).toBe(target);
        }
    });

    it("the prose labels carry ids and are rewritten from archer_wars_rules", () => {
        const xml = read(HUD_XML);
        expect(xml).toContain('id="ClassSelectSubtitle"');
        expect(xml).toContain('id="LoadingTagline"');
        for (const path of [CLASS_SELECT, LOADING_SCREEN]) {
            const source = read(path);
            expect(source).toContain('CustomNetTables.GetTableValue("archer_wars_rules", "match")');
            expect(source).toContain('CustomNetTables.SubscribeNetTableListener("archer_wars_rules"');
            expect(source).toContain("const DEFAULT_KILLS_TO_WIN = ");
        }
    });

    it("every panel's fallback literal agrees with GameMode's KILLS_TO_WIN", () => {
        for (const path of [KILLBOARD, LOCAL_HUD, CLASS_SELECT, LOADING_SCREEN]) {
            expect(panelFallback(path), path).toBe(serverKillsToWin());
        }
    });
});
