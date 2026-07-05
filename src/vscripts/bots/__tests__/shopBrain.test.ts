import { describe, expect, it } from "vitest";
import { findShopItem } from "../../lib/itemCatalog";
import { BASIC_BUILD_ORDER, FULL_ACTIVES_BUILD_ORDER, FULL_BUILD_ORDER, nextPurchase, shouldShop } from "../shopBrain";

describe("build orders", () => {
  it("every build-order entry exists in the shop catalog", () => {
    for (const name of FULL_BUILD_ORDER) {
      expect(findShopItem(name), name).toBeDefined();
    }
  });

  it("full build extends the basic build", () => {
    expect(FULL_BUILD_ORDER.slice(0, BASIC_BUILD_ORDER.length)).toEqual([...BASIC_BUILD_ORDER]);
  });
});

describe("nextPurchase", () => {
  it("tier none never shops", () => {
    expect(nextPurchase([], "none")).toBeUndefined();
  });

  it("walks the basic build in order", () => {
    expect(nextPurchase([], "basic")).toEqual({ itemName: "item_welling_boots", cost: 600 });
    expect(nextPurchase(["item_welling_boots"], "basic")).toEqual({ itemName: "item_reinforced_bow", cost: 750 });
    expect(nextPurchase(["item_welling_boots", "item_reinforced_bow"], "basic")).toBeUndefined();
  });

  it("tier full continues past the basic build", () => {
    const next = nextPurchase(["item_welling_boots", "item_reinforced_bow"], "full");
    expect(next).toBeDefined();
    expect(BASIC_BUILD_ORDER).not.toContain(next!.itemName);
  });

  it("tier fullActives continues past the full build into the burst gem", () => {
    const owned = [...FULL_BUILD_ORDER];
    expect(nextPurchase(owned, "fullActives")).toEqual({ itemName: "item_burst_gem", cost: 300 });
    expect(nextPurchase([...FULL_ACTIVES_BUILD_ORDER], "fullActives")).toBeUndefined();
  });
});

describe("shouldShop", () => {
  it("requires an affordable next item", () => {
    const next = { itemName: "item_welling_boots", cost: 600 };
    expect(shouldShop(599, next)).toBe(false);
    expect(shouldShop(600, next)).toBe(true);
    expect(shouldShop(9999, undefined)).toBe(false);
  });
});
