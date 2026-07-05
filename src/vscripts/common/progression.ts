// src/common/progression.ts
/**
 * Cross-match progression domain — the ONE place tier thresholds, tier-locked
 * heroes, and score math live (design spec 2026-07-05 §"Decisions").
 *
 * Imported by BOTH runtimes:
 *   - Convex backend (`backend/convex/model/stats.ts`) — plain TS
 *   - Dota vscripts via TSTL (`src/vscripts/systems/progression.ts`)
 * so it must stay dependency-free and use no APIs beyond baseline ES.
 */
export type TierName = "Wood" | "Bronze" | "Silver" | "Gold" | "Diamond";

export interface Tier {
    name: TierName;
    minKills: number;
}

/** Ascending by minKills — tierForKills depends on this ordering. */
export const TIERS: readonly Tier[] = [
    { name: "Wood", minKills: 0 },
    { name: "Bronze", minKills: 25 },
    { name: "Silver", minKills: 75 },
    { name: "Gold", minKills: 200 },
    { name: "Diamond", minKills: 500 },
];

/**
 * Tier-locked archer classes (design spec §3). The base 4 archers in
 * `systems/heroPick.ts#ALLOWED_ARCHER_HEROES` are always available and are
 * intentionally NOT listed here.
 */
export const TIER_LOCKED_HEROES: Readonly<Record<string, TierName>> = {
    npc_dota_hero_hoodwink: "Bronze", // Ranger
    npc_dota_hero_medusa: "Gold", // Trapper
    npc_dota_hero_sniper: "Diamond", // Deadeye
};

export function tierForKills(lifetimeKills: number): TierName {
    let current: TierName = TIERS[0].name;
    for (const tier of TIERS) {
        if (lifetimeKills >= tier.minKills) current = tier.name;
    }
    return current;
}

function tierRank(name: TierName): number {
    for (let i = 0; i < TIERS.length; i++) {
        if (TIERS[i].name === name) return i;
    }
    return 0;
}

export function unlockedClassesFor(lifetimeKills: number): string[] {
    const rank = tierRank(tierForKills(lifetimeKills));
    const unlocked: string[] = [];
    for (const heroName in TIER_LOCKED_HEROES) {
        if (tierRank(TIER_LOCKED_HEROES[heroName]) <= rank) unlocked.push(heroName);
    }
    return unlocked;
}

export function nextTierProgress(
    lifetimeKills: number,
): { next: TierName; atKills: number } | undefined {
    for (const tier of TIERS) {
        if (tier.minKills > lifetimeKills) return { next: tier.name, atKills: tier.minKills };
    }
    return undefined;
}

export function scoreFor(lifetimeKills: number, wins: number): number {
    return lifetimeKills + 10 * wins;
}
