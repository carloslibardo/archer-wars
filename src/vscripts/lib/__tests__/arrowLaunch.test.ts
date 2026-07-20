// Pure half of the shared arrow launch sequence (lib/arrowLaunch.ts), plus a
// drift lock between the KV `hit_radius` values and the TS fallback literals.
//
// Only the engine-free helpers are covered here: `fireArrow` itself is straight
// engine calls (ProjectileManager / threat registry) and is exercised by the
// headless VM smoke, not by vitest.
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { ARROW_SPAWN_OFFSET, resolveHitRadius } from "../arrowLaunch";

describe("resolveHitRadius (KV read with a hard floor)", () => {
    it("uses the KV value when it is positive", () => {
        expect(resolveHitRadius(70, 65)).toBe(70);
        expect(resolveHitRadius(0.5, 65)).toBe(0.5);
    });

    it("falls back when the key is missing (GetSpecialValueFor returns 0)", () => {
        // A typo'd/absent AbilityValues key reads back as 0. Without the floor
        // that would shrink the projectile hitbox to nothing and silently make
        // the ability impossible to land.
        expect(resolveHitRadius(0, 65)).toBe(65);
    });

    it("falls back on a negative value too", () => {
        expect(resolveHitRadius(-10, 50)).toBe(50);
    });
});

describe("ARROW_SPAWN_OFFSET", () => {
    it("matches the offset the bot threat registry assumes for arrow origins", () => {
        // threatRegistrySingleton.trackArrowLaunch offsets the tracked origin by
        // 60 units along the fire direction; fireArrow spawns the projectile at
        // the same offset. If these ever disagree bots dodge a phantom line.
        expect(ARROW_SPAWN_OFFSET).toBe(60);
    });
});

/**
 * Every `hit_radius` shipped in npc_abilities_custom.txt, and the fallback
 * literal its TS file declares. They must agree: the KV is what the engine
 * reads, the literal is what a bad KV read degrades to — a silent divergence
 * would mean the hitbox changes only when someone breaks the KV.
 */
const KV_PATH = join(__dirname, "..", "..", "..", "..", "game", "scripts", "npc", "npc_abilities_custom.txt");
const ABILITIES_DIR = join(__dirname, "..", "..", "abilities");

function parseKvHitRadii(): Record<string, number> {
    const text = readFileSync(KV_PATH, "utf-8");
    const found: Record<string, number> = {};
    let current: string | undefined;
    let depth = 0;
    for (const rawLine of text.split("\n")) {
        const line = rawLine.trim();
        if (line.startsWith("//")) continue;
        const header = /^"([a-z0-9_]+)"\s*$/.exec(line);
        if (header && depth === 1) current = header[1];
        const radius = /^"hit_radius"\s+"(\d+(?:\.\d+)?)"/.exec(line);
        if (radius && current) found[current] = Number(radius[1]);
        for (const ch of line) {
            if (ch === "{") depth++;
            else if (ch === "}") depth--;
        }
    }
    return found;
}

/** `const DEFAULT_HIT_RADIUS = <n>;` declared by an ability's TS file. */
function tsFallbackRadius(file: string): number {
    const text = readFileSync(join(ABILITIES_DIR, file), "utf-8");
    const m = /const DEFAULT_HIT_RADIUS = (\d+(?:\.\d+)?);/.exec(text);
    expect(m, `${file} declares no DEFAULT_HIT_RADIUS`).not.toBeNull();
    return Number(m![1]);
}

describe("hit_radius KV <-> TS fallback drift lock", () => {
    // Ability KV name -> the TS file whose fallback literal must match. The two
    // variants (spread_shot_volley / sniper_shot_deadeye) inherit their behavior
    // from the base class in abilities/variants.ts, so they read the BASE file's
    // fallback if their own KV key were ever removed.
    const PAIRS: Array<[string, string]> = [
        ["archer_arrow", "archer_arrow.ts"],
        ["archer_spread_shot", "archer_spread_shot.ts"],
        ["archer_sniper_shot", "archer_sniper_shot.ts"],
        ["archer_spread_shot_volley", "archer_spread_shot.ts"],
        ["archer_sniper_shot_deadeye", "archer_sniper_shot.ts"],
        ["archer_hook", "archer_hook.ts"],
        ["archer_explosive_arrow", "archer_explosive_arrow.ts"],
        ["archer_grapple_volley", "archer_grapple_volley.ts"],
    ];

    const kv = parseKvHitRadii();

    it("every projectile ability declares hit_radius in KV", () => {
        for (const [ability] of PAIRS) {
            expect(kv[ability], `${ability} is missing hit_radius`).toBeGreaterThan(0);
        }
    });

    it.each(PAIRS)("%s KV radius equals %s's fallback literal", (ability, file) => {
        expect(kv[ability]).toBe(tsFallbackRadius(file));
    });

    it("locks the pre-refactor numbers exactly (no balance change smuggled in)", () => {
        expect(kv).toMatchObject({
            archer_arrow: 70,
            archer_spread_shot: 65,
            archer_sniper_shot: 60,
            archer_spread_shot_volley: 65,
            archer_sniper_shot_deadeye: 60,
            archer_hook: 50,
            archer_explosive_arrow: 65,
            archer_grapple_volley: 60,
        });
    });
});
