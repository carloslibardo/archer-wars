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
 * v2 (2026-07-08 feedback batch, Item 1): the bird is handed to the owner
 * via `SetControllableByPlayer` + `SetOwner` so it's an owner-flown cloaked
 * scout — the player selects and moves it to reveal the area for a few
 * seconds (duration now 8s, down from 20s) before it auto-expires. This
 * replaces v1's stationary spawn-at-target-point behavior, which per the
 * design spec's own v1 principle ("no custom model work") never gave the
 * player control. The WC3 Falcon's "backlash damage if the bird dies"
 * mechanic is still dropped since the bird is invisible/untargetable
 * (nothing can kill it), which is itself already a simplification the Dota
 * version made over WC3.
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
            // Ownership must be (re-)set explicitly: CreateUnitByName's owner
            // params don't reliably stick GetOwner() for a summoned creature,
            // which is why this call exists at all. It was previously gated
            // behind `caster.GetPlayerOwner() !== undefined` — but that entity
            // accessor comes back nil for the quality-gate's force-spawned bot
            // heroes (same class of bug `lib/heroResolve.ts` documents for
            // GetSelectedHeroEntity/GetAssignedHero), so the gate silently
            // skipped SetOwner and the gate's "no live scout bird owned by
            // caster" check failed on every class. `GetPlayerOwnerID()` (the
            // ID, not the controller entity) stays reliable for these heroes
            // — see GameMode.ts/botEngine.ts/e2eBots.ts, all of which use the
            // ID accessor for exactly this reason — so use it here too.
            bird.SetOwner(caster);
            const playerId = caster.GetPlayerOwnerID();
            if (playerId !== -1) {
                bird.SetControllableByPlayer(playerId, true);
            }
            bird.AddNewModifier(caster, this, "modifier_archer_fade", { duration });
            bird.SetDayTimeVisionRange(visionRadius);
            bird.SetNightTimeVisionRange(visionRadius);
            Timers.CreateTimer(duration, () => {
                if (!bird.IsNull()) bird.ForceKill(false);
            });
        }

        // Stock soundevent prefix is "Hero_SkywrathMage" (no underscores in the
        // hero token) — the underscored name never resolved.
        // TODO(vm): verify soundevent fires — no local validation possible
        caster.EmitSound("Hero_SkywrathMage.ArcaneBolt.Target");
    }
}
