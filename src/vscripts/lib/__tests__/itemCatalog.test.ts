import { describe, expect, it } from "vitest";
import { CUT_ITEMS, findShopItem, SHOP_ITEMS } from "../itemCatalog";

describe("SHOP_ITEMS", () => {
  it("has exactly 19 entries, matching the dossier's '19 unique items' claim", () => {
    expect(SHOP_ITEMS.length).toBe(19);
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
});
