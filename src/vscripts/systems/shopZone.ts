// `archer_wars_shop`'s shape is declared once in `src/common/netTables.d.ts`
// (shared with the Panorama shop panel) rather than here.
//
// `@moddota/dota-lua-types` 4.38.2 exposes no `TriggerStartTouchEvent` /
// `TriggerEndTouchEvent` types and ships no trigger-touch game events at all
// — trigger-brush touch callbacks aren't a scriptable surface in this engine
// version. So instead of an entity-IO callback, this polls: every
// `POLL_INTERVAL_SECONDS` it does a `FindUnitsInRadius` around the shop
// point and diffs the result against the previous tick's in-zone set to
// derive enter/leave, which is the same "resolved by polling" pattern
// `systems/comeback.ts` already uses for its catch-up tick.
//
// `DEFAULT_SHOP_ZONE_RADIUS` is a placeholder pending the actual trigger brush
// dimensions from the Hammer map (design spec Phase 7) — see
// PLAN2-BUILD-TODO.md. It's now a constructor default rather than a hard-coded
// constant so the map/tests can override it once the real brush size is known.
const POLL_INTERVAL_SECONDS = 0.25;
const DEFAULT_SHOP_ZONE_RADIUS = 300;
// Map-center fallback used until the Hammer `archer_wars_shop_zone` entity is
// placed. The design spec puts the shop "at map center", so (0,0) is the best
// available guess; z is irrelevant to the flat-distance FindUnitsInRadius check.
const FALLBACK_SHOP_ORIGIN: [number, number, number] = [0, 0, 128];

/**
 * The center shop zone — design spec: "physical zone at map center, always
 * visible and exposed — deliberate ambush bait." This system tracks who's
 * standing within `radius` (default `DEFAULT_SHOP_ZONE_RADIUS`) of the entity
 * named `archer_wars_shop_zone` (to be placed in the Hammer map, per the design
 * spec's Phase 7) and exposes that via a net table. Until that entity exists it
 * falls back to map center and warns once (see `resolveShopOrigin`), so the
 * zone is functional pre-Hammer rather than silently dead.
 *
 * Scope note: this does NOT itself block item purchases outside the zone —
 * that enforcement belongs to the custom Panorama shop panel (design spec
 * Phase 8, "Panorama UI full pass"), which should read
 * `ShopZone.isPlayerInside(playerId)` (or the net table directly) before
 * allowing a buy click. `lib/shopEligibility.ts` provides the pure
 * `canPurchase`/`denialReason` predicate that panel should use. Tracked as an
 * open item in PLAN2-BUILD-TODO.md.
 */
export class ShopZone {
    private insidePlayers = new Set<PlayerID>();
    private timerName?: string;
    private warnedMissingEntity = false;
    private warnedStructureFailed = false;
    private markerParticle?: ParticleID;
    private structure?: CDOTA_BaseNPC;

    constructor(
        private readonly triggerName: string = "archer_wars_shop_zone",
        private readonly radius: number = DEFAULT_SHOP_ZONE_RADIUS,
    ) {
        if (IsServer()) {
            this.timerName = Timers.CreateTimer(POLL_INTERVAL_SECONDS, () => this.poll());
        }
    }

    stop(): void {
        if (this.timerName) Timers.RemoveTimer(this.timerName);
        if (this.structure !== undefined && !this.structure.IsNull()) {
            this.structure.RemoveSelf();
            this.structure = undefined;
        }
    }

    isPlayerInside(playerId: PlayerID): boolean {
        return this.insidePlayers.has(playerId);
    }

    private poll(): number {
        const origin = this.resolveShopOrigin();
        if (origin) {
            // Snap visuals to the plateau surface: the shop sits on the raised
            // map-center plateau (top z=384), while the fallback origin is z=128.
            // Detection is a flat 2D radius check so z is irrelevant there, but a
            // ring/structure drawn at z=128 would clip under the plateau.
            const grounded = GetGroundPosition(origin, undefined);
            this.ensureMarker(grounded);
            this.ensureStructure(grounded);
        }
        const nowInside = new Set<PlayerID>();

        if (origin) {
            // Reference team doesn't matter for filtering: BOTH combined with any
            // single reference team returns friendly-to-it + enemy-to-it, which is
            // every unit regardless of actual team — needed here since Archer Wars
            // FFA puts every player on their own team (see GameMode.ts's FFA_TEAMS).
            const units = FindUnitsInRadius(
                DotaTeam.NEUTRALS,
                origin,
                undefined,
                this.radius,
                UnitTargetTeam.BOTH,
                UnitTargetType.HERO,
                UnitTargetFlags.NONE,
                FindOrder.ANY,
                false,
            );

            for (const unit of units) {
                if (!unit.IsRealHero()) continue;
                nowInside.add(unit.GetPlayerOwnerID());
            }
        }

        for (const playerId of nowInside) {
            if (!this.insidePlayers.has(playerId)) this.syncNetTable(playerId, true);
        }
        for (const playerId of this.insidePlayers) {
            if (!nowInside.has(playerId)) this.syncNetTable(playerId, false);
        }

        this.insidePlayers = nowInside;
        return POLL_INTERVAL_SECONDS;
    }

    /**
     * Persistent gold ground ring at the zone edge so players can SEE where
     * the shop is (2026-07-05 playtest: nothing marked it — "cannot see where
     * the shop is"). range_display takes the radius on CP1.x. Created once,
     * lazily from poll(), because the origin may come from the Hammer entity
     * which need not exist at construction time.
     */
    private ensureMarker(origin: Vector): void {
        if (this.markerParticle !== undefined) return;
        this.markerParticle = ParticleManager.CreateParticle(
            "particles/ui_mouseactions/range_display.vpcf",
            ParticleAttachment.CUSTOMORIGIN,
            undefined,
        );
        ParticleManager.SetParticleControl(this.markerParticle, 0, origin);
        ParticleManager.SetParticleControl(this.markerParticle, 1, Vector(this.radius, 0, 0));
    }

    /**
     * Spawns a single visible shop landmark (`npc_archer_shop`) at the ring's
     * centre so the shop is more than a flat ground decal (2026-07-05/07-06
     * playtest: "no shop NPC/structure, only a green ring"). Created lazily from
     * poll() for the same reason as the marker (origin may resolve late), and
     * made invulnerable + phased + zero-hull so it can never block the walkway
     * through the ring. Server-only — units don't exist client-side.
     */
    private ensureStructure(origin: Vector): void {
        if (!IsServer()) return;
        if (this.structure !== undefined && !this.structure.IsNull()) return;

        const unit = CreateUnitByName(
            "npc_archer_shop",
            origin,
            false,
            undefined,
            undefined,
            DotaTeam.NEUTRALS,
        );
        if (!unit) {
            // Loud, once: a nil here means the unit KV failed to load (seen
            // 2026-07-07 when npc_units_custom.txt lacked BaseClass — the
            // engine spammed "entity class is NULL" once per poll, forever).
            if (!this.warnedStructureFailed) {
                this.warnedStructureFailed = true;
                print("[ShopZone] CreateUnitByName(npc_archer_shop) returned nil — check npc_units_custom.txt");
            }
            return;
        }

        unit.SetAbsOrigin(origin);
        unit.AddNewModifier(unit, undefined, "modifier_invulnerable", {});
        // Phased + zero hull: never blocks movement through the shop ring.
        unit.AddNewModifier(unit, undefined, "modifier_phased", {});
        unit.SetHullRadius(0);
        this.structure = unit;
    }

    private resolveShopOrigin(): Vector | undefined {
        const entity = Entities.FindByName(undefined, this.triggerName);
        if (entity) return entity.GetAbsOrigin();

        // Hammer entity not placed yet: instead of silently returning undefined
        // every tick (leaving the shop zone permanently empty and un-diagnosable),
        // fall back to map center so the zone is functional, and warn exactly once.
        if (!this.warnedMissingEntity) {
            this.warnedMissingEntity = true;
            print(
                `[ShopZone] entity "${this.triggerName}" not found — using map-center fallback ` +
                    `(${FALLBACK_SHOP_ORIGIN[0]}, ${FALLBACK_SHOP_ORIGIN[1]}). ` +
                    `Place the trigger in the Hammer map to set the real shop location.`,
            );
        }
        return Vector(FALLBACK_SHOP_ORIGIN[0], FALLBACK_SHOP_ORIGIN[1], FALLBACK_SHOP_ORIGIN[2]) as Vector;
    }

    private syncNetTable(playerId: PlayerID, insideShopZone: boolean): void {
        CustomNetTables.SetTableValue("archer_wars_shop", tostring(playerId), { insideShopZone });
    }
}
