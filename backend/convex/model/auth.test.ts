import { describe, expect, it } from "vitest";
import { isAuthorized } from "./auth";

describe("isAuthorized", () => {
    it("accepts matching secret", () => {
        expect(isAuthorized("s3cret", "s3cret")).toBe(true);
    });
    it("rejects mismatch, empty, and unset", () => {
        expect(isAuthorized("nope", "s3cret")).toBe(false);
        expect(isAuthorized(null, "s3cret")).toBe(false);
        expect(isAuthorized("s3cret", undefined)).toBe(false); // env unset => closed
        expect(isAuthorized("", "")).toBe(false);
    });
});
