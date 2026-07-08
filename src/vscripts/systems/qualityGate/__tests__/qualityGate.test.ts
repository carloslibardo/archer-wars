import { describe, expect, it } from "vitest";
import { buildGatePlan, GateScheduler, type GateKit } from "../qualityGate";

// Synthetic ability names — buildGatePlan is a pure passthrough over whatever
// kit data it's given, so it doesn't need to know real archer ability names
// (those are covered by effectChecks.test.ts / itemChecks.test.ts instead).
const KITS: GateKit[] = [
    { heroName: "assault", playerId: 0 as PlayerID, abilities: ["a1", "a2", "a3"] },
    { heroName: "sniper", playerId: 1 as PlayerID, abilities: ["b1", "b2", "b3", "b4"] },
    { heroName: "shadow", playerId: 2 as PlayerID, abilities: ["c1", "c2"] },
    { heroName: "demolitionist", playerId: 3 as PlayerID, abilities: ["d1", "d2", "d3"] },
    { heroName: "ranger", playerId: 4 as PlayerID, abilities: ["e1", "e2"] },
    { heroName: "trapper", playerId: 5 as PlayerID, abilities: ["f1", "f2", "f3"] },
    { heroName: "deadeye", playerId: 6 as PlayerID, abilities: ["g1", "g2"] },
];
const ITEM_NAMES = ["item_1", "item_2", "item_3"];

describe("buildGatePlan", () => {
    it("covers every class's every kit ability in phase A", () => {
        const plan = buildGatePlan(KITS, ITEM_NAMES);
        const abilitySteps = plan.filter(s => s.phase === "abilities");
        const expectedTotal = KITS.reduce((n, k) => n + k.abilities.length, 0);
        expect(abilitySteps.length).toBe(expectedTotal);
        for (const kit of KITS) {
            for (const ability of kit.abilities) {
                expect(abilitySteps).toContainEqual(
                    expect.objectContaining({ phase: "abilities", subject: ability, playerId: kit.playerId }),
                );
            }
        }
    });

    it("covers every catalog item with a buy + effect step, plus one merge step, in phase B", () => {
        const plan = buildGatePlan(KITS, ITEM_NAMES);
        const itemSteps = plan.filter(s => s.phase === "items");
        expect(itemSteps.filter(s => s.kind === "buy").length).toBe(ITEM_NAMES.length);
        expect(itemSteps.filter(s => s.kind === "effect").length).toBe(ITEM_NAMES.length);
        expect(itemSteps.filter(s => s.kind === "merge").length).toBe(1);
        for (const name of ITEM_NAMES) {
            expect(itemSteps).toContainEqual(expect.objectContaining({ kind: "buy", subject: name }));
            expect(itemSteps).toContainEqual(expect.objectContaining({ kind: "effect", subject: name }));
        }
    });

    it("has exactly one match step in phase C", () => {
        const plan = buildGatePlan(KITS, ITEM_NAMES);
        const matchSteps = plan.filter(s => s.phase === "match");
        expect(matchSteps.length).toBe(1);
        expect(matchSteps[0].kind).toBe("match");
    });

    it("orders phase A before phase B before phase C", () => {
        const plan = buildGatePlan(KITS, ITEM_NAMES);
        const phases = plan.map(s => s.phase);
        const lastAbilities = phases.lastIndexOf("abilities");
        const firstItems = phases.indexOf("items");
        const lastItems = phases.lastIndexOf("items");
        const firstMatch = phases.indexOf("match");
        expect(firstItems).toBeGreaterThan(lastAbilities);
        expect(firstMatch).toBeGreaterThan(lastItems);
    });

    it("pairs each item's buy step immediately before its own effect step", () => {
        const plan = buildGatePlan(KITS, ITEM_NAMES);
        const itemSteps = plan.filter(s => s.phase === "items" && s.kind !== "merge");
        for (let i = 0; i < itemSteps.length; i += 2) {
            expect(itemSteps[i].kind).toBe("buy");
            expect(itemSteps[i + 1].kind).toBe("effect");
            expect(itemSteps[i + 1].subject).toBe(itemSteps[i].subject);
        }
    });
});

// GateScheduler is what fixes the retry-orphaning bug: a first cut kept the
// match step as the tail element of the SAME array retries were push()ed
// onto, so any retry landed behind match in FIFO order and vanished the
// instant match was shifted off (silently — no PASS, no FAIL). These tests
// exercise the actual scheduler QualityGate uses, not a parallel model.
describe("GateScheduler", () => {
    it("never surfaces the match step while retryable work remains queued", () => {
        const scheduler = new GateScheduler<string>(["a", "b"], "match");

        const a = scheduler.next();
        expect(a).toBe("a");
        scheduler.retry(a!); // "a" needs another attempt — requeued behind "b"
        expect(scheduler.takeMatchStep()).toBeUndefined(); // "b" and retried "a" still pending

        const b = scheduler.next();
        expect(b).toBe("b");
        expect(scheduler.takeMatchStep()).toBeUndefined(); // retried "a" still pending

        const aRetry = scheduler.next();
        expect(aRetry).toBe("a"); // the retry is re-processed BEFORE match begins
        expect(scheduler.pendingCount).toBe(0);
        expect(scheduler.takeMatchStep()).toBe("match"); // only now, queue truly drained
    });

    it("a step requeued repeatedly is reprocessed every time, never orphaned behind match", () => {
        // Models a counter item (e.g. item_dual_arrows / item_astral_compass,
        // or the reinforced-bow rewiring) whose first N-1 attempts are
        // EXPECTED to fail and retry, reaching a terminal verdict only on
        // attempt N — the exact shape MAX_RETRIES-driven retries take in
        // QualityGate's real dispatch loop.
        const scheduler = new GateScheduler<string>(["counter_item"], "match");
        const attemptsSeen: string[] = [];
        for (let attempt = 1; attempt <= 5; attempt++) {
            const step = scheduler.next();
            expect(step).toBe("counter_item"); // reappears every single time — never vanishes
            attemptsSeen.push(step!);
            if (attempt < 5) scheduler.retry(step!); // 1..4 "fail", requeue for another try
            // Match must stay locked out for as long as the item is still cycling.
            expect(scheduler.takeMatchStep()).toBe(attempt < 5 ? undefined : "match");
        }
        expect(attemptsSeen).toEqual(["counter_item", "counter_item", "counter_item", "counter_item", "counter_item"]);
    });

    it("multiple independently-retrying steps all resolve before match, regardless of retry order", () => {
        const scheduler = new GateScheduler<string>(["x", "y", "z"], "match");
        // "y" needs 2 retries before it resolves; "x" and "z" resolve on
        // their first attempt.
        const retriesRemaining: Record<string, number> = { x: 0, y: 2, z: 0 };
        const resolved: string[] = [];
        let guard = 0;
        while (scheduler.pendingCount > 0 && guard++ < 100) {
            const step = scheduler.next()!;
            if (retriesRemaining[step] > 0) {
                retriesRemaining[step]--;
                scheduler.retry(step);
            } else {
                resolved.push(step);
            }
        }
        expect(resolved.sort()).toEqual(["x", "y", "z"]);
        expect(scheduler.takeMatchStep()).toBe("match");
    });

    it("the match step is exposed exactly once", () => {
        const scheduler = new GateScheduler<string>([], "match");
        expect(scheduler.takeMatchStep()).toBe("match");
        expect(scheduler.takeMatchStep()).toBeUndefined();
    });
});
