import { describe, it, expect } from "vitest";
import { showcaseCoverageLine, showcaseHeartbeatLine } from "../skillShowcase";

describe("showcaseCoverageLine", () => {
    it("formats a full-coverage line", () => {
        expect(showcaseCoverageLine(42, 42)).toBe("[SHOWCASE] COVERAGE shown=42/42");
    });
    it("formats a partial-coverage line", () => {
        expect(showcaseCoverageLine(40, 42)).toBe("[SHOWCASE] COVERAGE shown=40/42");
    });
});

describe("showcaseHeartbeatLine (spec 003 hang detector)", () => {
    it("formats the heartbeat marker the parser greps", () => {
        expect(showcaseHeartbeatLine(42.5)).toBe("[SHOWCASE] HEARTBEAT t=42.5");
    });
});
