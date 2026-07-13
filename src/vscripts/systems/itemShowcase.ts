import { heroForPlayer } from "../lib/heroResolve";
import { primeCounterForTest } from "../lib/arrowHitPipeline";
import { arrowSpeedBuff } from "../lib/arrowSpeedBuff";
import { ELEMENTAL_BOW_COMPONENTS, ELEMENTAL_BOW_ITEM } from "../lib/elementalBow";
import { buildItemShowcasePlan, CLUTTER_MODIFIERS, SHOWCASE_DUEL_PAD, type ItemShowcaseStep } from "../lib/showcaseLabels";
import { stopShowcaseHeartbeat } from "./skillShowcase";
import { ARENA } from "../lib/arenaManifest";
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

/** Long enough for the arrow to travel (~1.3s) + the proc to read on camera. */
const SHOWCASE_DWELL_S = 3.4;
const CAST_LEAD_S = 0.5;
/**
 * Carrier↔victim gap on the isolated pad (world +x). Mirrors the quality gate's
 * proven DUEL_DISTANCE (500): far enough the arrow reads as a fired shot, close
 * enough both frame together when the camera locks on the carrier.
 */
const DUEL_DISTANCE = 500;
const SHOWCASE_NET_TABLE = "archer_wars_showcase";
const SHOWCASE_CAMERA_PLAYER = 0 as PlayerID;
/**
 * After a bow arrow is fired, check the proc modifier landed. MUST exceed the
 * archer_arrow travel window (quality gate uses 1.3s) or the check false-fails
 * before the projectile reaches the victim — the exact bug the first item run
 * hit (all 4 elemental procs logged MISSING at a 1.0s check).
 */
const PROC_CHECK_DELAY_S = 1.6;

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
            stopShowcaseHeartbeat();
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
        // Fuse-chain steps (3 bows → fuse → burst gem) keep the bar so the HUD
        // visibly accumulates icons and the 3→1 fuse transition lands a frame
        // (spec 003 FR-004); every other step starts from a clean bar.
        if (!step.keepInventory) this.clearShowcaseItems(hero);

        const victim = this.liveVictim();
        this.stageDuel(hero, victim);

        // Camera on the CARRIER first, so the label is up + carrier centred
        // before the effect plays.
        //
        // NOTE: the carrier is the recording HOST's own hero (player 0, owned
        // from spawn via SetCustomGameForceHero), so the HUD inventory/ability
        // bar renders natively for the recording client — the fix for the
        // 2026-07-11 "empty bar" rejection, where a BOT carried the items and
        // Dota hid an enemy hero's bar from the spectating host. NEVER try to
        // reassign a bot's ownership/selection mid-game instead
        // (SetControllableByPlayer/SetOverrideSelectionEntity froze the engine
        // at game-time 0:08 — see f8de6bf).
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
                // Fuse the components already accumulated by the keepInventory
                // bow steps (spec 003 fuse chain — the HUD showed 3 bow icons
                // for a full dwell); top up any missing component defensively.
                for (const name of ELEMENTAL_BOW_COMPONENTS) {
                    if (!hero.FindItemInInventory(name)) hero.AddItemByName(name);
                }
                this.shopPurchase.fuseElementalBowsForShowcase(hero);
                if (hero.FindItemInInventory(ELEMENTAL_BOW_ITEM)) {
                    print("[SHOWCASE] ITEM FUSED");
                } else {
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

    /**
     * Isolates the carrier↔victim pair on a clean pad at the arena centre —
     * mirrors the quality gate's stageDuel, which is proven to frame the victim
     * and land arrow procs on camera. The first item run skipped this: the
     * carrier sat in its leftover skill-pass spot inside a persistent Locate
     * ring, and the victim (placed relative to that spot) projected off toward
     * the caption banner, so no victim ever framed and no proc read.
     */
    private stageDuel(hero: CDOTA_BaseNPC_Hero, victim: CDOTA_BaseNPC_Hero | undefined): void {
        // Strip leftover skill-pass AoE rings so the shot is a clean duel.
        for (const m of CLUTTER_MODIFIERS) if (hero.HasModifier(m)) hero.RemoveModifierByName(m);

        const [cx0, cy0] = ARENA.center;
        const cx = cx0 + SHOWCASE_DUEL_PAD.x;
        const cy = cy0 + SHOWCASE_DUEL_PAD.y;
        // Scatter every other bot to the rim so only the pair is in frame.
        const rim = ARENA.spawnRadius;
        const n = Math.max(1, this.victims.length + 1);
        let i = 0;
        for (const pid of this.victims) {
            const other = heroForPlayer(pid);
            if (!other || other.IsNull() || other === hero || other === victim) continue;
            const ang = (i++ / n) * 2 * Math.PI;
            FindClearSpaceForUnit(other, GetGroundPosition(Vector(cx + rim * Math.cos(ang), cy + rim * Math.sin(ang), 0), other), true);
            other.Stop();
        }

        FindClearSpaceForUnit(hero, GetGroundPosition(Vector(cx, cy, 0), hero), true);
        hero.Stop();
        if (victim) {
            FindClearSpaceForUnit(victim, GetGroundPosition(Vector(cx + DUEL_DISTANCE, cy, 0), victim), true);
            victim.Stop();
            victim.SetHealth(victim.GetMaxHealth());
            for (const m of CLUTTER_MODIFIERS) if (victim.HasModifier(m)) victim.RemoveModifierByName(m);
            hero.FaceTowards(victim.GetAbsOrigin());
        }
    }

    /** Demo arrows fly at this fraction of base speed (see comment in fireArrow). */
    private static readonly DEMO_ARROW_SPEED_MULT = 0.35;

    /** Fires the carrier's basic arrow at the victim so on-hit item procs run. */
    private fireArrow(hero: CDOTA_BaseNPC_Hero, victim: CDOTA_BaseNPC_Hero | undefined): void {
        const arrow = hero.FindAbilityByName("archer_arrow");
        if (!arrow || arrow.IsNull()) return;
        if (arrow.GetLevel() < 1) arrow.SetLevel(1);
        // Slow every demo arrow to DEMO_ARROW_SPEED_MULT (this also replaces
        // any pending Raiju speed buff from a prior step's forced proc). Two
        // spec 004 lessons drove this: (1) the raiju buff made the merge arrow
        // cross the duel gap in ~1 frame (runs 20260713T014504Z..021750Z read
        // the fused projectile as INVISIBLE); (2) even at base speed 1800 the
        // 390u hop lasts ~3 frames — too few for thin skins (run 025758Z:
        // mirana arrow showed only its impact starburst). At 0.35x the flight
        // spans ~9 frames at 15 fps, so every element's skin lands on camera.
        arrowSpeedBuff.override(hero.entindex(), ItemShowcase.DEMO_ARROW_SPEED_MULT);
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
