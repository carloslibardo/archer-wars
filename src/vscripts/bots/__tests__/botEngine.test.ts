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

/**
 * Lifecycle: an engine that is never stopped keeps its think timers and its
 * entity_hurt subscription alive forever — so a second engine (quality gate
 * after an e2e run, a re-hosted match) would double every bot's order stream.
 */
describe("BotEngine lifecycle", () => {
  const shopZoneStub = {} as ShopZone;
  let timers: Array<() => number | undefined>;
  let stopListening: ReturnType<typeof vi.fn>;
  let state: number;

  beforeEach(() => {
    timers = [];
    stopListening = vi.fn();
    state = 4; // GAME_IN_PROGRESS
    vi.stubGlobal("print", () => undefined);
    vi.stubGlobal("Timers", {
      CreateTimer: (_delay: number, cb: () => number | undefined) => {
        timers.push(cb);
        return "timer";
      },
    });
    vi.stubGlobal("GameState", { POST_GAME: 6 });
    vi.stubGlobal("GameRules", { State_Get: () => state, GetGameTime: () => 0 });
    vi.stubGlobal("ListenToGameEvent", () => 77);
    vi.stubGlobal("StopListeningToGameEvent", stopListening);
    vi.stubGlobal("pcall", (fn: () => void) => {
      fn();
      return [true, undefined];
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it("stop() drops the roster, the listener and every timer", () => {
    const engine = new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);
    engine.addBot(1 as PlayerID);
    engine.start();
    expect(timers.length).toBeGreaterThan(0);

    engine.stop();

    expect(engine.driverCount).toBe(0);
    expect(stopListening).toHaveBeenCalledWith(77);
    // timers.lua only re-inserts a timer that returns a number — every
    // callback must now bow out with undefined.
    for (const cb of timers) expect(cb()).toBeUndefined();
  });

  it("is idempotent and never restarts once stopped", () => {
    const engine = new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);
    engine.start();
    engine.stop();
    engine.stop();
    expect(stopListening).toHaveBeenCalledTimes(1);
    const before = timers.length;
    engine.start();
    expect(timers.length).toBe(before);
  });

  it("halts itself at POST_GAME", () => {
    const engine = new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);
    engine.addBot(1 as PlayerID);
    engine.start();

    state = 6; // POST_GAME
    for (const cb of timers) expect(cb()).toBeUndefined();
    expect(engine.driverCount).toBe(0);
  });

  it("a second engine retires the first instead of double-driving bots", () => {
    const first = new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);
    first.addBot(1 as PlayerID);
    first.start();

    new BotEngine(shopZoneStub, E2E_SMOKE_PROFILE);

    expect(first.driverCount).toBe(0);
    expect(stopListening).toHaveBeenCalledWith(77);
  });
});
