import { describe, expect, it } from "vitest";
import {
  CATCHUP_XP_MAX_PER_TICK,
  computeCatchupXp,
  computeCatchupXpForAll,
} from "../comebackXp";

describe("computeCatchupXp", () => {
  it("gives 0 bonus to the leader", () => {
    expect(computeCatchupXp(10, 10)).toBe(0);
  });

  it("gives 0 bonus to a player ahead of the recorded leader", () => {
    expect(computeCatchupXp(12, 10)).toBe(0);
  });

  it("scales linearly with the kill gap", () => {
    expect(computeCatchupXp(0, 2)).toBe(30);
    expect(computeCatchupXp(5, 10)).toBe(75);
  });

  it("clamps to the max per-tick bonus for large gaps", () => {
    expect(computeCatchupXp(0, 100)).toBe(CATCHUP_XP_MAX_PER_TICK);
  });
});

describe("computeCatchupXpForAll", () => {
  it("only returns entries for trailing players", () => {
    const kills = new Map([[1, 10], [2, 3], [3, 10]]);
    const result = computeCatchupXpForAll(kills);
    expect(result.has(1)).toBe(false);
    expect(result.has(3)).toBe(false);
    expect(result.get(2)).toBe(computeCatchupXp(3, 10));
  });

  it("returns an empty map when everyone is tied", () => {
    const kills = new Map([[1, 0], [2, 0]]);
    expect(computeCatchupXpForAll(kills).size).toBe(0);
  });
});
