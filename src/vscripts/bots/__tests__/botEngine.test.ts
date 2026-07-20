import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BotEngine } from "../botEngine";
import { DIFFICULTY_TIERS, E2E_SMOKE_PROFILE, type DifficultyParams } from "../difficulty";
import type { ShopZone } from "../../systems/shopZone";

/**
 * Regression guard for the 2026-07-06 "bots stand still in a real match" bug.
 *
 * Real-match fill bots are seated via GameRules.AddBotPlayerWithEntityScript,
 * which does NOT register them as fake clients on retail clients. The old
 * BotEngine.addBot gated on PlayerResource.IsFakeClient and silently rejected
 * every fill bot, so the engine started with 0 agents and no bot ever thought.
 * The headless smoke never caught it — e2e mode drives its console-seated fake
 * clients through a separate loop (E2EBots.think), not BotEngine.
 *
 * These tests assert the engine registers the ids its caller curates WITHOUT
 * consulting IsFakeClient. Note: `PlayerResource` is intentionally left
 * undefined — the OLD code would throw a ReferenceError reaching for it, so
 * this test literally cannot pass against the regression.
 */
describe("BotEngine.addBot roster registration", () => {
  // BotEngine.start()/addBot log via the Dota `print` global; stub it so the
  // pure-vitest environment (no Dota engine) doesn't blow up. A profile
  // override is passed so addBot never reaches for the Convars global either.
  const shopZoneStub = {} as ShopZone;

  beforeEach(() => {
    vi.stubGlobal("print", () => {
      /* swallow engine console output */
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("registers a curated bot id even when it is not a fake client", () => {
    const engine = new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);
    engine.addBot(3 as PlayerID);
    expect(engine.driverCount).toBe(1);
  });

  it("registers every id in a multi-bot fill roster", () => {
    const engine = new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);
    for (const id of [0, 1, 2, 4, 7]) engine.addBot(id as PlayerID);
    expect(engine.driverCount).toBe(5);
  });

  it("is idempotent — a duplicate id is not driven twice", () => {
    const engine = new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);
    engine.addBot(5 as PlayerID);
    engine.addBot(5 as PlayerID);
    expect(engine.driverCount).toBe(1);
  });

  it("prefers a per-bot difficulty map over the profile/convar (spec 2026-07-14)", () => {
    const logs: string[] = [];
    vi.stubGlobal("print", (m: string) => logs.push(m));
    const perBot = new Map<PlayerID, DifficultyParams>([[3 as PlayerID, DIFFICULTY_TIERS.easy]]);
    // profileOverride is unfair; the mapped bot must still play easy, the
    // unmapped bot falls back to the profile.
    const engine = new BotEngine(
      shopZoneStub, E2E_SMOKE_PROFILE, undefined, undefined, undefined, undefined, perBot,
    );
    engine.addBot(3 as PlayerID);
    engine.addBot(4 as PlayerID);
    expect(logs.some(l => l.includes("player 3 difficulty easy"))).toBe(true);
    expect(logs.some(l => l.includes("player 4 difficulty unfair"))).toBe(true);
  });
});
