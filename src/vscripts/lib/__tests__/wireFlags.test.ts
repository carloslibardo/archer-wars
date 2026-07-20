import { describe, expect, it } from "vitest";
import { normalizeFlag } from "../wireFlags";

describe("normalizeFlag", () => {
  // The whole point: in Lua `0` is truthy, so `value ? 1 : 0` returned 1 for an
  // explicit off (systems/botSelect.ts "Fill: Off" silently enabled bot fill).
  it("maps the numeric 0 the wire sends to 0", () => {
    expect(normalizeFlag(0)).toBe(0);
  });

  it("maps false and undefined to 0", () => {
    expect(normalizeFlag(false)).toBe(0);
    expect(normalizeFlag(undefined)).toBe(0);
  });

  it("maps 1 and true to 1", () => {
    expect(normalizeFlag(1)).toBe(1);
    expect(normalizeFlag(true)).toBe(1);
  });
});
