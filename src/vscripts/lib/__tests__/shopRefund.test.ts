import { describe, expect, it } from "vitest";
import { refundDecision } from "../shopRefund";
import { resolvePurchasedShopItem } from "../itemCatalog";

describe("refundDecision", () => {
  it("removes the BUILT item (not the recipe) for an out-of-zone recipe purchase", () => {
    // The engine combines the recipe before dota_item_purchased fires, so the
    // recipe name is no longer in the inventory — looking it up found nothing
    // and the player kept the upgrade AND got the gold back.
    const resolved = resolvePurchasedShopItem("item_recipe_marksmans_luck_2")!;
    const d = refundDecision("item_recipe_marksmans_luck_2", resolved, false);
    expect(d.removeItemName).toBe("item_marksmans_luck_2");
    expect(d.refundGold).toBe(600); // recipe cost, not the 1200g built-item cost
  });

  it("removes the purchased item itself for a non-recipe out-of-zone purchase", () => {
    const resolved = resolvePurchasedShopItem("item_dual_arrows")!;
    const d = refundDecision("item_dual_arrows", resolved, false);
    expect(d.removeItemName).toBe("item_dual_arrows");
    expect(d.refundGold).toBe(300);
  });

  it("does nothing for an in-zone purchase", () => {
    const resolved = resolvePurchasedShopItem("item_dual_arrows")!;
    const d = refundDecision("item_dual_arrows", resolved, true);
    expect(d.removeItemName).toBeUndefined();
    expect(d.refundGold).toBe(0);
  });

  it("does nothing for an unresolved (non-catalog) item", () => {
    const d = refundDecision("item_tango", undefined, false);
    expect(d.removeItemName).toBeUndefined();
    expect(d.refundGold).toBe(0);
  });
});
