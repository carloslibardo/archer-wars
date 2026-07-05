/**
 * Per-bot humanizer (design spec §Humanizer): nine bots must not move in
 * lockstep. Each fake client gets a deterministic persona seeded from its
 * PlayerID — aggression ±10%, preferred-range offset ±100, think-interval
 * jitter ±15%, and a fixed orbit direction.
 */
export interface BotPersona {
    /** 0.9–1.1; >1 fights closer than the kit's preferred band. */
    aggression: number;
    /** -100..100 units added to the preferred engagement band. */
    rangeOffset: number;
    /** 0.85–1.15 multiplier on the think interval. */
    thinkJitter: number;
    orbitDir: 1 | -1;
}

/** Exact 32-bit integer multiply (Math.imul is unavailable under tstl). */
export function imul32(a: number, b: number): number {
    const aHi = (a >>> 16) & 0xffff;
    const aLo = a & 0xffff;
    const bHi = (b >>> 16) & 0xffff;
    const bLo = b & 0xffff;
    return (((aHi * bLo + aLo * bHi) << 16) + aLo * bLo) | 0;
}

/** Small deterministic PRNG (mulberry32) — pure, seedable, test-friendly. */
export function mulberry32(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let t = state;
        t = imul32(t ^ (t >>> 15), t | 1);
        t ^= t + imul32(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

export function personaFor(playerId: number): BotPersona {
    // Offset the seed so playerId 0 doesn't degenerate to seed 0.
    const rng = mulberry32(playerId * 2654435761 + 1);
    return {
        aggression: 0.9 + rng() * 0.2,
        rangeOffset: (rng() * 2 - 1) * 100,
        thinkJitter: 0.85 + rng() * 0.3,
        orbitDir: rng() < 0.5 ? 1 : -1,
    };
}
