import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ProjectileCallbackProbe } from "../projectileCallbackProbe";

const ABILITY_DIR = join(__dirname, "..", "..", "abilities");

/** The four damaging arrow abilities — the only ones with both hit callbacks. */
const ARROW_ABILITIES = [
    "archer_arrow",
    "archer_sniper_shot",
    "archer_explosive_arrow",
    "archer_spread_shot",
] as const;

describe("ProjectileCallbackProbe", () => {
    it("emits the marker line the first time a pair is seen", () => {
        const probe = new ProjectileCallbackProbe();
        expect(probe.record("handle", "archer_arrow")).toBe(
            "[VMDIAG] projectile-callback variant=handle ability=archer_arrow",
        );
    });

    it("stays quiet on every repeat of the same pair", () => {
        const probe = new ProjectileCallbackProbe();
        probe.record("handle", "archer_arrow");
        // A smoke match fires hundreds of arrows; one answer per pair is enough.
        expect(probe.record("handle", "archer_arrow")).toBeUndefined();
        expect(probe.record("handle", "archer_arrow")).toBeUndefined();
    });

    it("reports each variant separately for the same ability", () => {
        // Both would only ever appear together if the engine dispatch changed
        // mid-match — worth seeing rather than swallowing.
        const probe = new ProjectileCallbackProbe();
        expect(probe.record("handle", "archer_arrow")).toContain("variant=handle");
        expect(probe.record("plain", "archer_arrow")).toContain("variant=plain");
    });

    it("reports each ability separately for the same variant", () => {
        const probe = new ProjectileCallbackProbe();
        expect(probe.record("handle", "archer_arrow")).toContain("ability=archer_arrow");
        expect(probe.record("handle", "archer_sniper_shot")).toContain("ability=archer_sniper_shot");
    });

    it("reset re-arms the probe", () => {
        const probe = new ProjectileCallbackProbe();
        probe.record("plain", "archer_spread_shot");
        probe.reset();
        expect(probe.record("plain", "archer_spread_shot")).toBeDefined();
    });
});

describe("probe wiring", () => {
    /**
     * The probe only answers the dispatch question if EVERY path is marked:
     * an unmarked callback that fires looks identical to a callback that never
     * fires. Lock both calls into every damaging arrow ability.
     */
    it.each(ARROW_ABILITIES)("%s marks both projectile-hit callbacks", ability => {
        const source = readFileSync(join(ABILITY_DIR, `${ability}.ts`), "utf8");
        expect(source).toContain(`probeProjectileCallback("handle", "${ability}")`);
        expect(source).toContain(`probeProjectileCallback("plain", "${ability}")`);
    });

    it.each(ARROW_ABILITIES)("%s labels the probe with its own ability name", ability => {
        const source = readFileSync(join(ABILITY_DIR, `${ability}.ts`), "utf8");
        const labels = [...source.matchAll(/probeProjectileCallback\("(?:handle|plain)", "([^"]+)"\)/g)].map(
            m => m[1],
        );
        // A copy-paste that left another ability's name here would silently
        // attribute the dispatch answer to the wrong ability.
        expect(labels).toEqual([ability, ability]);
    });
});
