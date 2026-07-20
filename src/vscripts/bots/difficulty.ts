/**
 * Single source of truth for bot difficulty (design spec §Difficulty model).
 * One parameter table per tier — every bot behavior knob reads from here:
 * tier-varying knobs live in `DIFFICULTY_TIERS`, tier-independent ones in
 * `BOT_TUNING` below it.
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

/**
 * Shared bot behavior knobs — the tier-INDEPENDENT half of the difficulty
 * model. Every bot plays with these regardless of `DifficultyParams`; they used
 * to be file-local constants in `bots/botAgent.ts`, which made this file's
 * "every bot behavior knob reads from here" claim false and left a tuner with
 * two places to look. Values are unchanged from botAgent — this block is a
 * relocation, not a retune.
 *
 * DELIBERATE FUTURE WORK: making any of these scale per difficulty tier (e.g.
 * a slower `castHoldSeconds` on easy, a wider `huntRange` on unfair) is a
 * BALANCE change and needs a playtest, so it is not done here. When it is, the
 * knob moves into `DifficultyParams` and each tier gets its own value; until
 * then all four tiers share these.
 */
export const BOT_TUNING = {
    /** Reflex layer: how long a dodge step suppresses new macro orders. */
    dodgeLockSeconds: 0.4,
    /**
     * How long ENGAGE holds all new orders after issuing a cast. Turning to face
     * the target plus the cast point (0.2-0.4s) exceeds the 0.25s think tick, so
     * re-issuing orbit-move + cast every tick cancels the windup forever — the
     * 2026-07-07 EngineDrive smoke: ~39 cast orders/s, zero arrows released,
     * zero kills in 10 min (arrowBlocked=0 proved the cooldown never started).
     * Expiry doubles as the stuck-cast timeout (target fled out of range).
     */
    castHoldSeconds: 0.9,
    /** Radius a HUNT waypoint may be rolled within. */
    huntRange: 2500,
    /** Nothing seen/heard this long → head for the field center (shop + action). */
    noContactRoamSeconds: 10,
    /** Per-tick strafe angle while orbiting an engaged target. */
    orbitStepRadians: 0.45,
    /** Enemies within this of the target count as a cluster (AoE preference). */
    clusterRadius: 350,
} as const;

export function difficultyFromConvar(value: number): DifficultyParams {
    const index = Math.max(0, Math.min(DIFFICULTY_ORDER.length - 1, Math.floor(value)));
    return DIFFICULTY_TIERS[DIFFICULTY_ORDER[index]];
}

/**
 * Showcase-only per-bot difficulty spread (spec 2026-07-14, `archer_wars_e2e_diffmix`).
 * The nine non-Shadow foes fill these tiers in add-order — 2 easy, 3 medium,
 * 2 hard, 2 unfair — so a single recorded match visibly contains every tier.
 */
export const SHOWCASE_FOE_TIERS: readonly BotDifficulty[] = [
    "easy", "easy", "medium", "medium", "medium", "hard", "hard", "unfair", "unfair",
];

/**
 * The difficulty a bot plays at in the Shadow-POV showcase match. The Shadow
 * (Drow) bot is always `unfair` — active enough to reach kills so the POV stays
 * watchable; every other bot draws its tier from `SHOWCASE_FOE_TIERS` by its
 * position among the non-Shadow bots (`foeIndex`), wrapping if more than nine.
 */
export function showcaseTierForBot(isShadow: boolean, foeIndex: number): DifficultyParams {
    if (isShadow) return DIFFICULTY_TIERS.unfair;
    const tier = SHOWCASE_FOE_TIERS[foeIndex % SHOWCASE_FOE_TIERS.length];
    return DIFFICULTY_TIERS[tier];
}

/**
 * Star-POV foe spread (spec 2026-07-14 v2, `archer_wars_e2e_star`). Foes are
 * capped at `hard` — the v1 showcase proved an unfair rival can out-farm the
 * star (player 8 won 20-4), so no seat but the star plays unfair.
 */
export const STAR_FOE_TIERS: readonly BotDifficulty[] = [
    "easy", "easy", "easy", "easy", "medium", "medium", "medium", "medium", "hard",
];

/**
 * The difficulty a bot plays at in the star-POV showcase match. The star
 * (player 0's piloted hero) is always `unfair`; every foe draws its tier from
 * `STAR_FOE_TIERS` by add-order, wrapping if more than nine.
 */
export function starTierForBot(isStar: boolean, foeIndex: number): DifficultyParams {
    if (isStar) return DIFFICULTY_TIERS.unfair;
    const tier = STAR_FOE_TIERS[foeIndex % STAR_FOE_TIERS.length];
    return DIFFICULTY_TIERS[tier];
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
