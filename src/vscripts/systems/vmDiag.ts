import { ALLOWED_ARCHER_HEROES } from "./heroPick";

/**
 * VM-only introspection for facts the dev Mac cannot establish, because they
 * are owned by files that only ship inside a Dota install.
 *
 * **What this dumps: ability slots.** Each archer overrides a base hero IN
 * PLACE, so every key the custom KV omits is inherited — talents, stock map
 * abilities, and (the reason this matters) the base hero's INNATE, which stays
 * at level 1 and castable. Which slot indices those occupy is a stock
 * `npc_heroes.txt` fact, and that file is packed compressed inside pak01
 * (confirmed ungreppable; the VM ships no vpk extractor). The engine will
 * happily enumerate what it actually built, though, so ask it instead.
 *
 * The 2026-07-20 run is what produced `lib/inheritedAbilities.ts`: talents sat
 * at level 0 (inert, no talent UI exists), the stock map abilities were inert
 * for lack of map entities, and two innates were live on skillshot-only
 * classes. Re-run after any base-hero swap or Dota patch.
 *
 * **What this deliberately does NOT do: verify soundevents.** An earlier
 * version emitted every soundevent name hoping an unknown one would make the
 * engine complain. A red test settled it — a deliberately bogus name
 * (`Archer_Wars.DeliberatelyBogusSoundEvent`) was pushed through a full smoke
 * run on 2026-07-20 and the engine logged *nothing*: no error, no warning, no
 * mention. `EmitSound` on an unknown event is silent all the way down, so the
 * probe could not distinguish a good name from a garbage one and was removed
 * rather than left as a green light that proves nothing. See
 * `EMITTED_SOUNDEVENTS` for what that leaves.
 *
 * Gated on `archer_wars_vm_diag` (default 0) so it cannot reach a real match.
 * Output uses `[VMDIAG]` markers, the marker-contract style the rest of the
 * harness parses.
 */

/** Dota packs talents into the ability slot range; sweep well past them. */
const MAX_ABILITY_SLOTS = 24;

/**
 * Every soundevent the ability/item layer emits — an inventory, NOT a
 * verification. Nothing in this repo can prove these names resolve: the
 * engine is silent on unknown events (see the red test above) and the stock
 * soundevent manifests are packed compressed. The only remaining check is a
 * human with audio on, playing each class, and this list is the checklist for
 * that pass.
 *
 * The drift test in `__tests__/vmDiagSounds.test.ts` scans the source for
 * every `EmitSound` literal and fails if this list does not match exactly, so
 * the checklist cannot silently fall behind the code. That test is what caught
 * the original five `TODO(vm)` markers covering only five of thirteen sounds.
 */
export const EMITTED_SOUNDEVENTS = [
    "DOTA_Item.Dust.Activate", // archer_locate
    "Hero_AbyssalUnderlord.FirestormCast", // item_sacrificial_gem
    "Hero_Bloodseeker.BloodBathHeal", // item_burst_gem
    "Hero_BountyHunter.Jinada", // archer_fade
    "Hero_BountyHunter.Track", // item_vision_gem
    "Hero_Clinkz.Strafe", // archer_detonate
    "Hero_Clinkz.StrafeCast", // archer_explosive_arrow
    "Hero_Mirana.ArrowCast", // archer_sniper_shot
    "Hero_Puck.Phase.Cast", // item_swap_gem (caster + target)
    "Hero_Pudge.RotatingHook", // archer_hook, archer_grapple_volley, item_pull_gem
    "Hero_SkywrathMage.ArcaneBolt.Target", // archer_scout_bird
    "Hero_WindRunner.Powershot", // archer_arrow, archer_spread_shot
    "Hero_WitchDoctor.MaledictImpact", // archer_holy_arrow
] as const;

export class VmDiag {
    /** Hero names already dumped — one dump per class, not per respawn. */
    private dumped = new Set<string>();

    constructor() {
        if (!IsServer()) return;
        if (!this.enabled()) return;
        ListenToGameEvent("npc_spawned", event => this.onNpcSpawned(event), undefined);
    }

    private enabled(): boolean {
        return (Convars.GetInt("archer_wars_vm_diag") ?? 0) > 0;
    }

    private onNpcSpawned(event: NpcSpawnedEvent): void {
        const unit = EntIndexToHScript(event.entindex) as CDOTA_BaseNPC | undefined;
        if (!unit || !unit.IsRealHero()) return;

        const name = unit.GetUnitName();
        if (!(ALLOWED_ARCHER_HEROES as readonly string[]).includes(name)) return;

        this.dumpAbilitySlots(unit, name);
    }

    /**
     * `[VMDIAG] slot hero=<base name> i=<index> ability=<name> level=<n>` for
     * every occupied slot. Read it against `lib/inheritedAbilities.ts`: an
     * entry that is neither ours, nor a talent, nor a stock map ability is a
     * leak the strip should have removed.
     *
     * Note this only reports classes that actually SPAWN. Three are
     * tier-locked, so a plain smoke never exercises them — the strip is written
     * as a predicate rather than a denylist for exactly that reason.
     */
    private dumpAbilitySlots(hero: CDOTA_BaseNPC, name: string): void {
        if (this.dumped.has(name)) return;
        this.dumped.add(name);

        for (let slot = 0; slot < MAX_ABILITY_SLOTS; slot++) {
            const ability = hero.GetAbilityByIndex(slot);
            if (!ability) continue;
            print(
                `[VMDIAG] slot hero=${name} i=${slot} ability=${ability.GetAbilityName()} ` +
                    `level=${ability.GetLevel()}`,
            );
        }
        print(`[VMDIAG] slots-done hero=${name}`);
    }
}
