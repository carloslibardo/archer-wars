import { describe, expect, it } from "vitest";
import { canPurchase, denialReason, purchaseConfirmationMessage, totalRecipeCost } from "../shopEligibility";

describe("canPurchase", () => {
  it("requires both zone presence and enough gold", () => {
    expect(canPurchase({ insideShopZone: true, gold: 300, cost: 300 })).toBe(true);
    expect(canPurchase({ insideShopZone: true, gold: 299, cost: 300 })).toBe(false);
    expect(canPurchase({ insideShopZone: false, gold: 9999, cost: 300 })).toBe(false);
  });
});

describe("denialReason", () => {
  it("prioritizes zone check over gold check", () => {
    expect(denialReason({ insideShopZone: false, gold: 0, cost: 300 })).toBe("not_in_zone");
  });

  it("reports insufficient gold when in zone but poor", () => {
    expect(denialReason({ insideShopZone: true, gold: 100, cost: 300 })).toBe("insufficient_gold");
  });

  it("returns undefined when purchase is allowed", () => {
    expect(denialReason({ insideShopZone: true, gold: 300, cost: 300 })).toBeUndefined();
  });
});

describe("totalRecipeCost", () => {
  it("sums recipe + item cost", () => {
    expect(totalRecipeCost(300, 600)).toBe(900);
  });
});

describe("purchaseConfirmationMessage", () => {
  it("names the purchased item so passive buys aren't silent", () => {
    expect(purchaseConfirmationMessage("Dual Arrows")).toBe("Purchased: Dual Arrows");
  });
});
