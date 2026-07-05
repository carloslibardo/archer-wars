import { describe, expect, it } from "vitest";
import { clampBotCount } from "../botSelect";

describe("clampBotCount", () => {
  it("passes an in-range count through unchanged", () => {
    expect(clampBotCount(5, 9)).toBe(5);
    expect(clampBotCount(1, 9)).toBe(1);
    expect(clampBotCount(9, 9)).toBe(9);
  });

  it("keeps an explicit zero (seat no bots)", () => {
    expect(clampBotCount(0, 9)).toBe(0);
    expect(clampBotCount(0, 0)).toBe(0);
  });

  it("collapses any negative request to 0", () => {
    expect(clampBotCount(-1, 9)).toBe(0);
    expect(clampBotCount(-5, 9)).toBe(0);
  });

  it("clamps an above-max request down to min(9, empty slots)", () => {
    expect(clampBotCount(20, 9)).toBe(9);
    expect(clampBotCount(10, 9)).toBe(9);
    // ceiling is capped at the empty-slot count: only 2 slots free -> max 2.
    expect(clampBotCount(4, 2)).toBe(2);
    // no empty slots -> any positive request collapses to 0.
    expect(clampBotCount(3, 0)).toBe(0);
  });

  it("floors a fractional in-range request", () => {
    expect(clampBotCount(4.9, 9)).toBe(4);
    expect(clampBotCount(5.1, 9)).toBe(5);
  });

  it("never exceeds the 9-bot hard ceiling even with many free slots", () => {
    expect(clampBotCount(50, 50)).toBe(9);
  });
});
