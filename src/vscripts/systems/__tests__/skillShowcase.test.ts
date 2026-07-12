import { describe, it, expect } from "vitest";
import { showcaseCoverageLine } from "../skillShowcase";

describe("showcaseCoverageLine", () => {
    it("formats a full-coverage line", () => {
        expect(showcaseCoverageLine(42, 42)).toBe("[SHOWCASE] COVERAGE shown=42/42");
    });
    it("formats a partial-coverage line", () => {
        expect(showcaseCoverageLine(40, 42)).toBe("[SHOWCASE] COVERAGE shown=40/42");
    });
});
