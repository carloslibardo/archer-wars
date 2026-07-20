import { describe, expect, it } from "vitest";
import { MAX_PLAYER_SLOTS, firstHumanSeat } from "../playerSlots";

const valid = (ids: number[]) => (id: number) => ids.includes(id);
const fake = (ids: number[]) => (id: number) => ids.includes(id);

describe("MAX_PLAYER_SLOTS", () => {
  it("is the engine slot width (24), not the 10 FFA slots", () => {
    expect(MAX_PLAYER_SLOTS).toBe(24);
  });
});

describe("firstHumanSeat", () => {
  it("returns the lowest valid non-fake seat", () => {
    expect(firstHumanSeat(valid([2, 3, 5]), fake([2]))).toBe(3);
  });

  it("skips every fake client (bot-only lobby has no host)", () => {
    expect(firstHumanSeat(valid([0, 1, 2]), fake([0, 1, 2]))).toBeUndefined();
  });

  it("returns undefined when no seat is valid", () => {
    expect(firstHumanSeat(valid([]), fake([]))).toBeUndefined();
  });

  it("finds a human seated above the 10 FFA slots", () => {
    expect(firstHumanSeat(valid([17]), fake([]))).toBe(17);
    expect(firstHumanSeat(valid([17]), fake([]), 10)).toBeUndefined();
  });
});
