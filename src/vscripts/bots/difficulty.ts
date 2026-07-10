/**
 * Single source of truth for bot difficulty (design spec §Difficulty model).
 * One parameter table per tier — every bot behavior knob reads from here.
 * Selected via convar `archer_wars_bot_difficulty` (0-3, registered in
 * GameMode.Activate) or the host's `-difficulty <tier>` chat command
 * (systems/difficultyChat.ts).
 */
export type BotDifficulty = "easy" | "medium" | "hard" | "unfair";

export const DIFFICULTY_ORDER: readonly BotDifficulty[] = ["easy", "medium", "hard", "unfair"];

export interface DifficultyParams {
    name: BotDifficulty;
    /** Gaussian σ, degrees, applied to every aimed cast. */
    aimErrorSigmaDeg: number;
    /** "jitter" = linear intercept with damped velocity (humans juke). */
    leadPrediction: "none" | "linear" | "jitter";
    /** A bot only perceives an arrow this long after launch. */
    reactionMs: number;
    /** Probability a perceived threat triggers a dodge move. */
    dodgeChance: number;
    fadeRule: "never" | "lowHp" | "bigThreat" | "optimal";
    /** 0 basic arrow only, 1 + class ability, 2 full kit, 3 full kit + combos. */
    kitTier: 0 | 1 | 2 | 3;
    shoppingTier: "none" | "basic" | "full" | "fullActives" | "validation";
    locateRule: "never" | "offCooldown" | "noVisibleEnemy" | "hunting";
    /** Retreat when HP fraction drops to this. */
    retreatHpPct: number;
    /** Unfair: threshold shifts up when outnumbered (botAgent.nextState). */
    dynamicRetreat: boolean;
    /** Unfair only: cast item actives (e.g. Burst Gem on retreat). */
    useItemActives: boolean;
}

export const DIFFICULTY_TIERS: Record<BotDifficulty, DifficultyParams> = {
    easy: {
        name: "easy",
        aimErrorSigmaDeg: 12,
        leadPrediction: "none",
        reactionMs: 600,
        dodgeChance: 0.2,
        fadeRule: "never",
        kitTier: 0,
        shoppingTier: "none",
        locateRule: "never",
        retreatHpPct: 0.15,
        dynamicRetreat: false,
        useItemActives: false,
    },
    medium: {
        name: "medium",
        aimErrorSigmaDeg: 7,
        leadPrediction: "linear",
        reactionMs: 400,
        dodgeChance: 0.45,
        fadeRule: "lowHp",
        kitTier: 1,
        shoppingTier: "basic",
        locateRule: "offCooldown",
        retreatHpPct: 0.25,
        dynamicRetreat: false,
        useItemActives: false,
    },
    hard: {
        name: "hard",
        aimErrorSigmaDeg: 3,
        leadPrediction: "linear",
        reactionMs: 250,
        dodgeChance: 0.75,
        fadeRule: "bigThreat",
        kitTier: 2,
        shoppingTier: "full",
        locateRule: "noVisibleEnemy",
        retreatHpPct: 0.35,
        dynamicRetreat: false,
        useItemActives: false,
    },
    unfair: {
        name: "unfair",
        aimErrorSigmaDeg: 1,
        leadPrediction: "jitter",
        reactionMs: 150,
        dodgeChance: 0.9,
        fadeRule: "optimal",
        kitTier: 3,
        shoppingTier: "fullActives",
        locateRule: "hunting",
        retreatHpPct: 0.35,
        dynamicRetreat: true,
        useItemActives: true,
    },
};

/**
 * Deterministic profile for the headless e2e smoke: maximally aggressive
 * (never retreats/shops/dodges) so the spawn→kill→win loop stays fast and
 * bounded, while still exercising real aim + kit-cast code paths.
 */
export const E2E_SMOKE_PROFILE: DifficultyParams = {
    name: "unfair",
    aimErrorSigmaDeg: 1,
    leadPrediction: "linear",
    reactionMs: 0,
    dodgeChance: 0,
    fadeRule: "never",
    kitTier: 1,
    shoppingTier: "none",
    locateRule: "hunting",
    retreatHpPct: 0,
    dynamicRetreat: false,
    useItemActives: false,
};

export function difficultyFromConvar(value: number): DifficultyParams {
    const index = Math.max(0, Math.min(DIFFICULTY_ORDER.length - 1, Math.floor(value)));
    return DIFFICULTY_TIERS[DIFFICULTY_ORDER[index]];
}

/** Parses "-difficulty easy|medium|hard|unfair" (case/whitespace tolerant). */
export function parseDifficultyCommand(text: string): BotDifficulty | undefined {
    const prefix = "-difficulty";
    const normalized = text.trim().toLowerCase();
    if (!normalized.startsWith(prefix)) return undefined;

    // Require at least one whitespace separator between command and tier.
    const rest = normalized.slice(prefix.length);
    const tierStr = rest.trim();
    if (rest === tierStr || !tierStr) return undefined;

    // Ensure it's a single word (no spaces)
    if (tierStr.includes(" ")) return undefined;

    const tier = tierStr as BotDifficulty;
    return DIFFICULTY_ORDER.includes(tier) ? tier : undefined;
}
