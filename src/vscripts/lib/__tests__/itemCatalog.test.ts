import { describe, expect, it } from "vitest";
import {
  ALL_PURCHASABLE_ITEMS,
  CUT_ITEMS,
  findShopItem,
  resolvePurchasedShopItem,
  SHOP_ITEMS,
  UPGRADE_TIER_ITEMS,
} from "../itemCatalog";

describe("SHOP_ITEMS", () => {
  it("has exactly 19 entries, matching the dossier's '19 unique items' claim", () => {
    // Upgrade TIERS (Marksman's Luck 2/3) live in UPGRADE_TIER_ITEMS, not here:
    // the dossier counts them as one item, and SHOP_ITEMS doubles as the
    // "demonstrate each item once" contract for the showcase / quality gate /
    // bot validation build.
    expect(SHOP_ITEMS.length).toBe(19);
  });

  it("exposes the purchasable Marksman's Luck tiers at their KV costs (600/1200/1800)", () => {
    // Regression lock: tiers 2/3 ship in shops.txt but had no catalog entry, so
    // resolvePurchasedShopItem returned undefined and ShopPurchaseGuard never
    // refunded an out-of-zone buy of them.
    expect(ALL_PURCHASABLE_ITEMS.length).toBe(SHOP_ITEMS.length + UPGRADE_TIER_ITEMS.length);
    expect(findShopItem("item_marksmans_luck")!.cost).toBe(600);
    expect(findShopItem("item_marksmans_luck_2")!.cost).toBe(1200);
    expect(findShopItem("item_marksmans_luck_3")!.cost).toBe(1800);
  });

  it("has unique internal names", () => {
    const names = SHOP_ITEMS.map(i => i.internalName);
    expect(new Set(names).size).toBe(names.length);
  });

  it("never includes the 3 cut items", () => {
    const names = SHOP_ITEMS.map(i => i.internalName);
    for (const cut of CUT_ITEMS) {
      expect(names).not.toContain(cut);
    }
  });

  it("finds a known item by internal name", () => {
    expect(findShopItem("item_dual_arrows")?.displayName).toBe("Dual Arrows");
    expect(findShopItem("item_does_not_exist")).toBeUndefined();
  });

  it("recipe items carry a recipeCost distinct from the final item cost", () => {
    const welling = findShopItem("item_welling_boots")!;
    expect(welling.recipeCost).toBe(300);
    expect(welling.cost).toBe(600);
  });

  it("includes the 3 elemental bows as purchasable artifacts (2026-07-06: reported 'missing')", () => {
    // Regression lock: the bows were never missing from the catalog — they sit
    // at the bottom of the cost-sorted shop panel and fell below the fold. Keep
    // them present + priced so a future edit can't actually drop them.
    for (const name of ["item_phoenix_shortbow", "item_jotnar_warbow", "item_raiju_longbow"]) {
      const bow = findShopItem(name);
      expect(bow, `${name} must be in the shop catalog`).toBeDefined();
      expect(bow!.tab).toBe("artifacts");
      expect(bow!.cost).toBe(1000);
      // shopPurchase.ts charges the full cost, so resolving the final item must work.
      expect(resolvePurchasedShopItem(name)?.cost).toBe(1000);
    }
  });
});

describe("resolvePurchasedShopItem", () => {
  it("resolves a direct (non-recipe) item purchase at its full cost", () => {
    const resolved = resolvePurchasedShopItem("item_dual_arrows");
    expect(resolved?.item.internalName).toBe("item_dual_arrows");
    expect(resolved?.cost).toBe(300);
  });

  it("resolves a recipe piece purchase to its final item, at recipeCost", () => {
    const resolved = resolvePurchasedShopItem("item_recipe_welling_boots");
    expect(resolved?.item.internalName).toBe("item_welling_boots");
    expect(resolved?.cost).toBe(300);
  });

  it("resolves every recipeCost-bearing item's recipe name", () => {
    for (const item of ALL_PURCHASABLE_ITEMS) {
      if (item.recipeCost === undefined) continue;
      const recipeName = "item_recipe_" + item.internalName.slice("item_".length);
      const resolved = resolvePurchasedShopItem(recipeName);
      expect(resolved?.item.internalName).toBe(item.internalName);
      expect(resolved?.cost).toBe(item.recipeCost);
    }
  });

  it("resolves the Marksman's Luck tier recipes to their built item at recipe cost", () => {
    const t2 = resolvePurchasedShopItem("item_recipe_marksmans_luck_2");
    expect(t2?.item.internalName).toBe("item_marksmans_luck_2");
    expect(t2?.cost).toBe(600);
    const t3 = resolvePurchasedShopItem("item_recipe_marksmans_luck_3");
    expect(t3?.item.internalName).toBe("item_marksmans_luck_3");
    expect(t3?.cost).toBe(600);
  });

  it("returns undefined for unrelated / stock items", () => {
    expect(resolvePurchasedShopItem("item_tango")).toBeUndefined();
    expect(resolvePurchasedShopItem("item_recipe_does_not_exist")).toBeUndefined();
  });
});
