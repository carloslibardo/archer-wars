/**
 * Draws Pudge's meathook rope along a hook/grapple projectile's flight path.
 *
 * WHY: `pudge_meathook.vpcf` is a rope/beam particle — as a bare
 * CreateLinearProjectile `EffectName` it renders NOTHING (R11 report: "dont
 * show the progress state — the hook going"). It only draws between control
 * points, exactly like `modifier_grapple_pull`'s reel chain. So we spawn it
 * manually: CP0 follows the caster's hand, CP1 is ticked along the computed
 * path (spawnOrigin + dir * speed * elapsed), CP2 carries the speed the
 * particle uses for its rope segment animation. Self-expires after the
 * flight time (range / speed); callers may also destroy it early (on grab)
 * via the returned callback so the pull chain takes over cleanly.
 */
const HOOK_ROPE_PARTICLE = "particles/units/heroes/hero_pudge/pudge_meathook.vpcf";
const ROPE_TICK = 0.03;

export function spawnHookTravelRope(
    caster: CDOTA_BaseNPC,
    spawnOrigin: Vector,
    dir: Vector,
    speed: number,
    range: number,
): () => void {
    const pfx = ParticleManager.CreateParticle(HOOK_ROPE_PARTICLE, ParticleAttachment.CUSTOMORIGIN, caster);
    ParticleManager.SetParticleControlEnt(
        pfx,
        0,
        caster,
        ParticleAttachment.ABSORIGIN_FOLLOW,
        "attach_hitloc",
        caster.GetAbsOrigin(),
        true,
    );
    ParticleManager.SetParticleControl(pfx, 1, spawnOrigin);
    ParticleManager.SetParticleControl(pfx, 2, Vector(speed, 0, 0));

    const start = GameRules.GetGameTime();
    const maxTime = speed > 0 ? range / speed : 0;
    let destroyed = false;

    const destroy = (): void => {
        if (destroyed) return;
        destroyed = true;
        ParticleManager.DestroyParticle(pfx, false);
        ParticleManager.ReleaseParticleIndex(pfx);
    };

    Timers.CreateTimer(ROPE_TICK, () => {
        if (destroyed) return undefined;
        const elapsed = GameRules.GetGameTime() - start;
        if (elapsed >= maxTime) {
            destroy();
            return undefined;
        }
        const tip = (spawnOrigin + dir * speed * elapsed) as Vector;
        ParticleManager.SetParticleControl(pfx, 1, tip);
        return ROPE_TICK;
    });

    return destroy;
}
