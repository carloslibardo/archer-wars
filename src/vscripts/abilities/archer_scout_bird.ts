import { BaseAbility, registerAbility } from "../lib/dota_ts_adapter";
import "../modifiers/modifier_archer_fade";

/**
 * Scout Bird — design spec's shared ability-progression step 3 ("cloaked
 * scout bird (map vision tool)"), lineage: dossier's Sniper-only "Summon Hawk
 * / Ayden" (Dota) and the WC3 "Falcon" companion ancestor.
 *
 * DESIGN-FRESH reconciliation: the dossier ties Summon Hawk to Sniper alone
 * (Ability3, unique kit slot) while the design spec frames "cloaked scout
 * bird" as a universal step in every archer's ability progression. This
 * remake follows the design spec: Scout Bird is shared by Assault, Sniper,
 * and Shadow. Demolitionist gets `archer_detonate` in this slot instead
 * (pairing with its Explosive Arrow kit) — see PLAN2-BUILD-TODO.md.
 *
 * v1 keeps the bird stationary (spawned at the target point) rather than a
 * moving/patrolling companion — per the design spec's own principle that v1
 * archers use existing Dota bases with "no custom model work"; a moving bird
 * would need bespoke unit AI. It grants vision for a duration then expires;
 * the WC3 Falcon's "backlash damage if the bird dies" mechanic is dropped
 * for v1 since the bird is invisible/untargetable (nothing can kill it),
 * which is itself already a simplification the Dota version made over WC3.
 */
@registerAbility()
export class archer_scout_bird extends BaseAbility {
    OnSpellStart(): void {
        const caster = this.GetCaster();
        const point = this.GetCursorPosition();
        const duration = this.GetSpecialValueFor("duration");
        const visionRadius = this.GetSpecialValueFor("vision_radius");

        const bird = CreateUnitByName(
            "npc_archer_scout_bird",
            point,
            false,
            caster,
            caster,
            caster.GetTeam(),
        );
        if (bird) {
            bird.AddNewModifier(caster, this, "modifier_archer_fade", { duration });
            bird.SetDayTimeVisionRange(visionRadius);
            bird.SetNightTimeVisionRange(visionRadius);
            Timers.CreateTimer(duration, () => {
                if (!bird.IsNull()) bird.ForceKill(false);
            });
        }

        caster.EmitSound("Hero_Skywrath_Mage.ArcaneBolt.Target");
    }
}
