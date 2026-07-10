import { describe, expect, it } from "vitest";
import { SHOP_ITEMS, findShopItem } from "../../lib/itemCatalog";
import { ELEMENTAL_BOW_COMPONENTS } from "../../lib/elementalBow";
import {
    BASIC_BUILD_ORDER,
    BOW_CARRIER_ROTATE,
    FULL_ACTIVES_BUILD_ORDER,
    FULL_BUILD_ORDER,
    VALIDATION_BUILD_ORDER,
    nextPurchase,
    shouldShop,
} from "../shopBrain";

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

  it("validation tier walks the broad build and then completes", () => {
    // Every entry exists in the catalog.
    for (const name of VALIDATION_BUILD_ORDER) {
      expect(findShopItem(name), name).toBeDefined();
    }
    // Walk the whole order via growing ownership; it must terminate.
    const owned: string[] = [];
    let steps = 0;
    let next = nextPurchase(owned, "validation");
    while (next && steps < 50) {
      owned.push(next.itemName);
      next = nextPurchase(owned, "validation");
      steps++;
    }
    expect(next).toBeUndefined();
    expect(owned).toEqual([...VALIDATION_BUILD_ORDER]);
  });

  it("validation build surfaces variety: an active, a proc, boots, and all 3 elemental bows", () => {
    expect(VALIDATION_BUILD_ORDER).toContain("item_burst_gem"); // active
    expect(VALIDATION_BUILD_ORDER).toContain("item_dual_arrows"); // proc
    expect(VALIDATION_BUILD_ORDER).toContain("item_welling_boots"); // boots
    for (const bow of ELEMENTAL_BOW_COMPONENTS) {
      expect(VALIDATION_BUILD_ORDER, bow).toContain(bow); // fusion components
    }
  });

  it("validation build covers EVERY shop item (no item is un-buyable on the recording)", () => {
    const inOrder = new Set(VALIDATION_BUILD_ORDER);
    for (const item of SHOP_ITEMS) {
      expect(inOrder.has(item.internalName), item.internalName).toBe(true);
    }
    expect(VALIDATION_BUILD_ORDER.length).toBe(SHOP_ITEMS.length);
  });

  it("per-bot rotation makes different bots buy different first items", () => {
    // Empty inventory, different rotate seeds → different first purchase, so a
    // roster of bots spreads across the catalog despite each hero's slot cap.
    const first = (rotate: number) => nextPurchase([], "validation", rotate)?.itemName;
    const seeds = [0, 1, 5, 11, 18];
    const distinct = new Set(seeds.map(first));
    expect(distinct.size).toBeGreaterThan(1);
    // Each rotation still lands on a real catalog item.
    for (const name of distinct) expect(findShopItem(name!)).toBeDefined();
  });

  it("rotation is a pure cyclic shift — union of all rotations equals the full order", () => {
    const n = VALIDATION_BUILD_ORDER.length;
    const firsts = new Set<string>();
    for (let r = 0; r < n; r++) firsts.add(nextPurchase([], "validation", r)!.itemName);
    // Every item is some rotation's first pick → the roster can reach all of them.
    expect(firsts.size).toBe(n);
  });

  it("rotation is ignored for real-match tiers (fixed priority order)", () => {
    expect(nextPurchase([], "basic", 3)).toEqual(nextPurchase([], "basic", 0));
    expect(nextPurchase([], "full", 7)).toEqual(nextPurchase([], "full", 0));
  });

  it("bow-carrier rotation buys all 3 elemental bows first (fusion surfaces on video)", () => {
    const owned: string[] = [];
    const firstThree: string[] = [];
    for (let i = 0; i < 3; i++) {
      const next = nextPurchase(owned, "validation", BOW_CARRIER_ROTATE);
      expect(next).toBeDefined();
      firstThree.push(next!.itemName);
      owned.push(next!.itemName);
    }
    for (const bow of ELEMENTAL_BOW_COMPONENTS) {
      expect(firstThree, bow).toContain(bow);
    }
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
