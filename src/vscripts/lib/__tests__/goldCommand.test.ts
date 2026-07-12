import { describe, it, expect } from "vitest";
import { parseGoldCommand, DEFAULT_GOLD } from "../goldCommand";

describe("parseGoldCommand", () => {
    it("bare -gold grants the default", () => {
        expect(parseGoldCommand("-gold")).toBe(DEFAULT_GOLD);
    });

    it("parses an explicit amount", () => {
        expect(parseGoldCommand("-gold 50000")).toBe(50000);
    });

    it("is case-insensitive and trims surrounding space", () => {
        expect(parseGoldCommand("  -GOLD 250 ")).toBe(250);
    });

    it("tolerates extra spaces between token and amount", () => {
        expect(parseGoldCommand("-gold   777")).toBe(777);
    });

    it("floors a fractional amount", () => {
        expect(parseGoldCommand("-gold 99.9")).toBe(99);
    });

    it("falls back to default on a non-positive amount", () => {
        expect(parseGoldCommand("-gold -5")).toBe(DEFAULT_GOLD);
        expect(parseGoldCommand("-gold 0")).toBe(DEFAULT_GOLD);
    });

    it("falls back to default on a non-numeric amount", () => {
        expect(parseGoldCommand("-gold lots")).toBe(DEFAULT_GOLD);
    });

    it("requires the exact -gold token (not a prefix)", () => {
        expect(parseGoldCommand("-goldxyz")).toBeUndefined();
        expect(parseGoldCommand("-golden 5")).toBeUndefined();
    });

    it("ignores unrelated chat", () => {
        expect(parseGoldCommand("gg")).toBeUndefined();
        expect(parseGoldCommand("")).toBeUndefined();
        expect(parseGoldCommand("gold")).toBeUndefined();
    });
});
