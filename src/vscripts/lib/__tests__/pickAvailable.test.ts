import { describe, expect, it } from "vitest";
import { pickAvailable } from "../pickAvailable";

const ALL = [2, 3, 6, 7, 8, 9, 10, 11, 12, 13]; // shape of the 10 FFA team ids

describe("pickAvailable", () => {
    it("returns every free entry when requested is negative (fill-all default)", () => {
        expect(pickAvailable(ALL, [2], -1)).toEqual([3, 6, 7, 8, 9, 10, 11, 12, 13]);
    });

    it("excludes every used entry", () => {
        expect(pickAvailable(ALL, [2, 6, 13], -1)).toEqual([3, 7, 8, 9, 10, 11, 12]);
    });

    it("caps the result at the requested count, preserving order", () => {
        expect(pickAvailable(ALL, [2], 3)).toEqual([3, 6, 7]);
    });

    it("returns exactly zero entries for requested 0 (host chose no bots)", () => {
        expect(pickAvailable(ALL, [2], 0)).toEqual([]);
    });

    it("clamps a request above availability to what is free", () => {
        expect(pickAvailable(ALL, ALL.slice(0, 8), 5)).toEqual([12, 13]);
    });

    it("returns empty when everything is used", () => {
        expect(pickAvailable(ALL, ALL, -1)).toEqual([]);
    });

    it("floors a fractional request", () => {
        expect(pickAvailable(ALL, [2], 2.9)).toEqual([3, 6]);
    });

    it("ignores used entries that are not in the pool", () => {
        expect(pickAvailable([2, 3], [99], -1)).toEqual([2, 3]);
    });
});

describe("pickAvailable boundaries", () => {
  it("requesting 0 picks nothing even when entries are free", () => {
    expect(pickAvailable(["a", "b", "c"], [], 0)).toEqual([]);
  });

  it("requesting 0 with nothing free is still empty", () => {
    expect(pickAvailable(["a"], ["a"], 0)).toEqual([]);
  });
});
