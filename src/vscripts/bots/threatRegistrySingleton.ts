import { ThreatRegistry } from "./arrowTracker";

/**
 * Single shared threat registry: every arrow-firing ability tracks its
 * launch here, and the bot engine's Perception reads it. Split into its own
 * module (same pattern as lib/explosiveChargeRegistrySingleton) so ability
 * files and bot files import the exact same instance.
 */
export const threatRegistry = new ThreatRegistry();

/** Registers a just-launched linear arrow so bots can perceive and dodge it. */
export function trackArrowLaunch(opts: {
    ability: CDOTABaseAbility;
    caster: CDOTA_BaseNPC;
    abilityName: string;
    origin: Vector;
    dir: Vector;
    radius: number;
    /** Actual launch speed when it differs from the ability's "speed" special (e.g. Raiju boost). */
    speed?: number;
    /**
     * Actual flight distance when it differs from the ability's "range" special
     * — every launch site runs `terrainLaunchAdjust`, which SHORTENS the flight
     * into ruins/cliffs. Passing the nominal range instead made bots dodge
     * arrows that stop at a wall (phantom threats behind cover).
     */
    distance?: number;
}): void {
    threatRegistry.track({
        kind: "arrow",
        abilityName: opts.abilityName,
        casterPlayerId: opts.caster.GetPlayerOwnerID(),
        origin: { x: opts.origin.x + opts.dir.x * 60, y: opts.origin.y + opts.dir.y * 60 },
        dir: { x: opts.dir.x, y: opts.dir.y },
        speed: opts.speed !== undefined ? opts.speed : opts.ability.GetSpecialValueFor("speed"),
        distance: opts.distance !== undefined ? opts.distance : opts.ability.GetSpecialValueFor("range"),
        radius: opts.radius,
        firedAt: GameRules.GetGameTime(),
    });
}
