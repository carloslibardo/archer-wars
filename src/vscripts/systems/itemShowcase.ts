import { heroForPlayer } from "../lib/heroResolve";
import { primeCounterForTest } from "../lib/arrowHitPipeline";
import { ELEMENTAL_BOW_COMPONENTS, ELEMENTAL_BOW_ITEM } from "../lib/elementalBow";
import { buildItemShowcasePlan, type ItemShowcaseStep } from "../lib/showcaseLabels";
import type { ShopPurchase } from "./shopPurchase";

/**
 * Item showcase (spec 002 US3, tools-only) — runs AFTER the 42-cell skill pass
 * (systems/skillShowcase.ts). Walks each catalog item through the SAME caster-
 * framed camera + on-screen caption treatment the skills got, so item effects —
 * above all the elemental bows firing burning/frost/lightning arrows and the
 * fused Elemental Bow — are proven ON CAMERA, not just in the quality-gate LOG
 * (pass=94). Closes the last gap the 2026-07-11 review left ("skills visually
 * validated, items only in logs").
 *
 * One item per dwell: give the item to the carrier, frame the camera on the
 * carrier, publish the "<ITEM NAME> · <effect>" caption, then trigger the
 * effect against a live victim — fire an arrow (bows force-proc so the element
 * always lands), cast an active gem, place the ward, or prime + fire a counter
 * item's Nth-arrow payoff. Pure-stat items (boots, eagle eye, ...) have no
 * particle, so they flash their name + stat honestly (no faked effect) and
 * stay quality-gate-proven.
 *
 * Camera is server-locked via PlayerResource.SetCameraTarget (the net-table
 * client route does NOT move the tools host camera — same lesson as
 * skillShowcase/matchDirector), and the caption net table is shared with the
 * skill pass (src/panorama/showcaseLabel.ts).
 *
 * Inert in normal play: start() no-ops unless tools mode + the convar are set.
 */

const SHOWCASE_DWELL_S = 2.6;
const CAST_LEAD_S = 0.5;
/** Victim parked this far along +x from the carrier; camera looks at the carrier. */
const DUEL_OFFSET = 450;
const SHOWCASE_NET_TABLE = "archer_wars_showcase";
const SHOWCASE_CAMERA_PLAYER = 0 as PlayerID;
/** After a bow arrow is fired, check the proc modifier landed on the victim. */
const PROC_CHECK_DELAY_S = 1.0;

/** Coverage summary the VM parser greps for. Pure — unit-tested. */
export function itemShowcaseCoverageLine(shown: number, total: number): string {
    return `[SHOWCASE] ITEM COVERAGE shown=${shown}/${total}`;
}

export class ItemShowcase {
    private steps: ItemShowcaseStep[] = [];
    private shown = 0;
    private total = 0;

    constructor(
        private readonly carrier: PlayerID,
        private readonly victims: PlayerID[],
        private readonly shopPurchase: ShopPurchase,
    ) {}

    private showcaseEnabled(): boolean {
        return IsInToolsMode() && (Convars.GetInt("archer_wars_e2e_showcase") ?? 0) > 0;
    }

    public start(): void {
        if (!this.showcaseEnabled()) return;
        this.steps = buildItemShowcasePlan();
        this.total = this.steps.length;
        print(`[SHOWCASE] item begin — ${this.total} item(s)`);
        Timers.CreateTimer(CAST_LEAD_S, () => this.tick());
    }

    private tick(): number | undefined {
        const step = this.steps.shift();
        if (!step) {
            PlayerResource.SetCameraTarget(SHOWCASE_CAMERA_PLAYER, undefined);
            print(itemShowcaseCoverageLine(this.shown, this.total));
            print("[SHOWCASE] item done");
            print("[SHOWCASE] done"); // final done marker the recorder polls
            return undefined;
        }
        this.perform(step);
        return SHOWCASE_DWELL_S;
    }

    private perform(step: ItemShowcaseStep): void {
        const hero = heroForPlayer(this.carrier);
        if (!hero || hero.IsNull()) {
            print(`[SHOWCASE] ITEM SKIP ${step.internalName}: no carrier`);
            return;
        }
        hero.SetHealth(hero.GetMaxHealth());
        hero.GiveMana(1000);
        this.clearShowcaseItems(hero);

        const victim = this.liveVictim();
        if (victim) {
            victim.SetHealth(victim.GetMaxHealth());
            const c = hero.GetAbsOrigin();
            FindClearSpaceForUnit(victim, GetGroundPosition(Vector(c.x + DUEL_OFFSET, c.y, c.z), victim), true);
        }

        // Camera on the CARRIER first, so the label is up + carrier centred
        // before the effect plays.
        PlayerResource.SetCameraTarget(SHOWCASE_CAMERA_PLAYER, hero);
        const origin = hero.GetAbsOrigin();
        this.publish(origin.x, origin.y, step);

        this.trigger(step, hero, victim);

        this.shown++;
        print(`[SHOWCASE] ITEM SHOWN ${step.internalName} (${step.label.className} · ${step.label.abilityName})`);
    }

    private trigger(step: ItemShowcaseStep, hero: CDOTA_BaseNPC_Hero, victim: CDOTA_BaseNPC_Hero | undefined): void {
        switch (step.kind) {
            case "proc":
                hero.AddItemByName(step.internalName);
                this.fireArrow(hero, victim);
                this.scheduleProcCheck(step, victim);
                break;
            case "merge":
                for (const name of ELEMENTAL_BOW_COMPONENTS) hero.AddItemByName(name);
                this.shopPurchase.fuseElementalBowsForShowcase(hero);
                if (!hero.FindItemInInventory(ELEMENTAL_BOW_ITEM)) {
                    print(`[SHOWCASE] ITEM PROC ${step.internalName} MISSING (fuse did not produce ${ELEMENTAL_BOW_ITEM})`);
                }
                this.fireArrow(hero, victim);
                this.scheduleProcCheck(step, victim);
                break;
            case "active-unit": {
                const item = hero.AddItemByName(step.internalName);
                if (item && !item.IsNull() && victim) hero.CastAbilityOnTarget(victim, item, this.carrier);
                break;
            }
            case "active-self": {
                const item = hero.AddItemByName(step.internalName);
                if (item && !item.IsNull()) hero.CastAbilityNoTarget(item, this.carrier);
                break;
            }
            case "active-ground": {
                const item = hero.AddItemByName(step.internalName);
                if (item && !item.IsNull()) {
                    const c = hero.GetAbsOrigin();
                    hero.CastAbilityOnPosition(GetGroundPosition(Vector(c.x + 200, c.y, c.z), hero), item, this.carrier);
                }
                break;
            }
            case "counter": {
                const item = hero.AddItemByName(step.internalName);
                if (item && !item.IsNull() && step.primeSpecial) {
                    const every = Math.floor(item.GetSpecialValueFor(step.primeSpecial));
                    primeCounterForTest(step.internalName, hero.entindex(), every);
                }
                this.fireArrow(hero, victim);
                break;
            }
            case "stat":
                // Passive stat, no particle — equip + label honestly.
                hero.AddItemByName(step.internalName);
                break;
        }
    }

    /** Fires the carrier's basic arrow at the victim so on-hit item procs run. */
    private fireArrow(hero: CDOTA_BaseNPC_Hero, victim: CDOTA_BaseNPC_Hero | undefined): void {
        const arrow = hero.FindAbilityByName("archer_arrow");
        if (!arrow || arrow.IsNull()) return;
        if (arrow.GetLevel() < 1) arrow.SetLevel(1);
        const at = victim ? victim.GetAbsOrigin() : ((hero.GetAbsOrigin() + RandomVector(400)) as Vector);
        hero.CastAbilityOnPosition(at, arrow, this.carrier);
    }

    /** Deferred log cross-check that the forced proc modifier actually landed. */
    private scheduleProcCheck(step: ItemShowcaseStep, victim: CDOTA_BaseNPC_Hero | undefined): void {
        if (!step.procModifier || !victim) return;
        const mod = step.procModifier;
        const target = victim;
        Timers.CreateTimer(PROC_CHECK_DELAY_S, () => {
            const landed = !target.IsNull() && target.HasModifier(mod);
            print(`[SHOWCASE] ITEM PROC ${step.internalName} ${landed ? "landed" : "MISSING"} (${mod})`);
            return undefined;
        });
    }

    /** Removes any catalog item left on the carrier so each step is isolated. */
    private clearShowcaseItems(hero: CDOTA_BaseNPC_Hero): void {
        for (const s of buildItemShowcasePlan()) {
            const held = hero.FindItemInInventory(s.internalName);
            if (held && !held.IsNull()) hero.RemoveItem(held);
        }
        for (const name of ELEMENTAL_BOW_COMPONENTS) {
            const held = hero.FindItemInInventory(name);
            if (held && !held.IsNull()) hero.RemoveItem(held);
        }
    }

    private publish(x: number, y: number, step: ItemShowcaseStep): void {
        CustomNetTables.SetTableValue(SHOWCASE_NET_TABLE, "cast", {
            x,
            y,
            className: step.label.className,
            abilityName: step.label.abilityName,
            hotkey: step.label.hotkey,
            t: GameRules.GetGameTime(),
        });
    }

    private liveVictim(): CDOTA_BaseNPC_Hero | undefined {
        for (const playerId of this.victims) {
            const hero = heroForPlayer(playerId);
            if (hero && !hero.IsNull()) return hero;
        }
        return undefined;
    }
}
