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
     * The probe answers the dispatch question only if the surviving hook is
     * marked: an unmarked callback that fires looks identical to one that never
     * fires.
     *
     * This used to assert BOTH `handle` and `plain` were wired, back when both
     * callbacks were declared. They no longer are — see the double-dispatch
     * regression guard below — so exactly one call site is correct now.
     */
    it.each(ARROW_ABILITIES)("%s marks its projectile-hit callback", ability => {
        const source = readFileSync(join(ABILITY_DIR, `${ability}.ts`), "utf8");
        expect(source).toContain(`probeProjectileCallback("handle", "${ability}")`);
    });

    it.each(ARROW_ABILITIES)("%s labels the probe with its own ability name", ability => {
        const source = readFileSync(join(ABILITY_DIR, `${ability}.ts`), "utf8");
        const labels = [...source.matchAll(/probeProjectileCallback\("(?:handle|plain)", "([^"]+)"\)/g)].map(
            m => m[1],
        );
        // A copy-paste that left another ability's name here would silently
        // attribute the dispatch answer to the wrong ability.
        expect(labels).toEqual([ability]);
    });
});

describe("double-dispatch regression", () => {
    /**
     * The engine calls BOTH `OnProjectileHit` and `OnProjectileHitHandle` when
     * an ability declares both — measured on the VM 2026-07-21, strict
     * plain→handle order at an identical game time, per-variant totals locked
     * in lockstep over a full match.
     *
     * While both were declared, every arrow hit ran `resolveArrowHit` twice:
     * double damage, double lifesteal, two crit rolls, two mana-steal rolls,
     * and every-Nth item counters (Dual Arrows, Astral Compass) advancing at
     * twice the intended rate. Re-adding the handle-less hook as a "safety net"
     * reintroduces all of that silently — no crash, no error, just numbers that
     * are quietly wrong.
     */
    it.each(ARROW_ABILITIES)("%s declares OnProjectileHitHandle and nothing else", ability => {
        const source = readFileSync(join(ABILITY_DIR, `${ability}.ts`), "utf8");
        expect(source).toContain("OnProjectileHitHandle(");
        // Method DECLARATION, not the substring inside OnProjectileHitHandle.
        expect(source).not.toMatch(/\n\s*OnProjectileHit\(/);
    });

    it.each(ARROW_ABILITIES)("%s resolves each hit exactly once", ability => {
        const source = readFileSync(join(ABILITY_DIR, `${ability}.ts`), "utf8");
        // Spread shot fires three projectiles per cast but each lands its own
        // hit through the single callback, so one call site is right for all.
        const calls = source.match(/resolveArrowHit\(\{/g) ?? [];
        expect(calls).toHaveLength(1);
    });
});
