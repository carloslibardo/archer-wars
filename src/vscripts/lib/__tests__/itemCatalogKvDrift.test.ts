// KV <-> catalog drift lock. `game/scripts/npc/npc_items_custom.txt` +
// `game/scripts/shops.txt` are what the ENGINE executes; `lib/itemCatalog.ts`
// is what the TS side (shop panel, purchase handler, shop-zone refund guard)
// believes. When they drift, the guard silently stops covering an item: the
// 2026 review found item_marksmans_luck_2/_3 shipped in shops.txt at 1200/1800g
// with no SHOP_ITEMS entry, so resolvePurchasedShopItem returned undefined and
// the two most expensive weapons were buyable from anywhere on the map.
//
// Pure node file reads (same pattern as lib/__tests__/locFiles.test.ts) — no
// engine, no KV library: the file format is flat enough to scan by hand.
import { readFileSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import { ALL_PURCHASABLE_ITEMS, findShopItem } from "../itemCatalog";

const SCRIPTS_DIR = join(__dirname, "..", "..", "..", "..", "game", "scripts");

interface KvItem {
    name: string;
    cost?: number;
    isRecipe: boolean;
    result?: string;
}

/** Top-level `"item_x" { ... }` blocks of npc_items_custom.txt, one nesting level deep. */
function parseKvItems(): KvItem[] {
    const text = readFileSync(join(SCRIPTS_DIR, "npc", "npc_items_custom.txt"), "utf-8");
    const items: KvItem[] = [];
    let current: KvItem | undefined;
    let depth = 0;
    for (const rawLine of text.split("\n")) {
        const line = rawLine.trim();
        if (line.startsWith("//")) continue;
        const header = /^"(item_[a-z0-9_]+)"\s*$/.exec(line);
        if (header && depth === 1) {
            current = { name: header[1], isRecipe: false };
            items.push(current);
        }
        const cost = /^"ItemCost"\s+"(\d+)"/.exec(line);
        if (cost && current) current.cost = Number(cost[1]);
        if (/^"ItemRecipe"\s+"1"/.test(line) && current) current.isRecipe = true;
        const result = /^"ItemResult"\s+"(item_[a-z0-9_]+)"/.exec(line);
        if (result && current) current.result = result[1];
        for (const ch of line) {
            if (ch === "{") depth++;
            else if (ch === "}") depth--;
        }
    }
    return items;
}

/** Every `"item" "item_x"` line of shops.txt = what a player can actually buy. */
function parseShopItems(): string[] {
    const text = readFileSync(join(SCRIPTS_DIR, "shops.txt"), "utf-8");
    const names: string[] = [];
    for (const rawLine of text.split("\n")) {
        const line = rawLine.trim();
        if (line.startsWith("//")) continue;
        const m = /^"item"\s+"(item_[a-z0-9_]+)"/.exec(line);
        if (m) names.push(m[1]);
    }
    return names;
}

const kvItems = parseKvItems();
const kvByName = new Map(kvItems.map(i => [i.name, i]));
const shopNames = parseShopItems();

describe("npc_items_custom.txt <-> lib/itemCatalog.ts", () => {
    it("parses the KV and shop files (guards the parser itself)", () => {
        expect(kvItems.length).toBeGreaterThan(20);
        expect(shopNames.length).toBeGreaterThan(15);
        expect(kvByName.get("item_marksmans_luck_3")?.cost).toBe(1800);
    });

    it("every item purchasable in shops.txt has a SHOP_ITEMS entry at the KV cost", () => {
        for (const name of shopNames) {
            const kv = kvByName.get(name);
            expect(kv, `${name} is in shops.txt but has no KV definition`).toBeDefined();
            const entry = findShopItem(name);
            expect(entry, `${name} is purchasable but missing from SHOP_ITEMS`).toBeDefined();
            expect(entry!.cost, `${name} cost drifted from its KV ItemCost`).toBe(kv!.cost);
        }
    });

    it("every catalog entry exists in the KV at the same cost", () => {
        for (const entry of ALL_PURCHASABLE_ITEMS) {
            const kv = kvByName.get(entry.internalName);
            expect(kv, `${entry.internalName} is in the catalog but not in the KV`).toBeDefined();
            expect(kv!.cost).toBe(entry.cost);
        }
    });

    it("recipeCost matches the KV recipe entry that builds the item", () => {
        for (const entry of ALL_PURCHASABLE_ITEMS) {
            const recipe = kvItems.find(i => i.isRecipe && i.result === entry.internalName);
            if (entry.recipeCost === undefined) {
                expect(recipe, `${entry.internalName} has a KV recipe but no recipeCost`).toBeUndefined();
                continue;
            }
            expect(recipe, `${entry.internalName} declares recipeCost with no KV recipe`).toBeDefined();
            expect(recipe!.cost).toBe(entry.recipeCost);
            // shopPurchaseGuard resolves recipes by name convention, so the KV
            // recipe must follow `item_recipe_<suffix>` too.
            expect(recipe!.name).toBe("item_recipe_" + entry.internalName.slice("item_".length));
        }
    });
});
