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
import { shopPoints } from "../lib/arenaManifest";

const POLL_INTERVAL_SECONDS = 0.25;
const DEFAULT_SHOP_ZONE_RADIUS = 300;
// Design spec: shops are "always visible and exposed — deliberate ambush
// bait". Permanent fog-of-war viewers over every shop for every FFA team make
// that literal — the shop structure, its ring and its MinimapIcon render for
// everyone from the horn (2026-07-07 playtest: west shop never found —
// a creature's minimap icon only draws while the unit is visible, and nothing
// ever gave vision of it). AddFOWViewer is duration-based, so poll() re-adds
// them on a cadence with overlap (35s viewer refreshed every 30s = no blink).
const VISION_REFRESH_SECONDS = 30;
const VISION_VIEWER_DURATION = 35;
const SHOP_VISION_RADIUS = 500;
// Nominal z for the manifest-derived fallback origins — the whole interior is
// flat field (Phase 3 flatten) at z=128, but GetGroundPosition snaps every
// origin to the real surface before use anyway, so this is only a placeholder
// that keeps the flat-distance FindUnitsInRadius check happy.
const FALLBACK_ORIGIN_Z = 128;

/**
 * The shop zones — design spec: "physical zone(s), always visible and exposed —
 * deliberate ambush bait." Map v2 (jul07) runs TWO shops: the arena center
 * and a fixed point out west (see `arenaManifest.shopPoints()`). This system
 * tracks who's standing within `radius` (default `DEFAULT_SHOP_ZONE_RADIUS`) of
 * ANY zone and exposes that via a net table. Origins come from every entity
 * named `archer_wars_shop_zone` (to be placed in the Hammer map, per the design
 * spec's Phase 7); until those exist it falls back to `shopPoints()` and warns
 * once (see `resolveShopOrigins`), so the zones are functional pre-Hammer rather
 * than silently dead.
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
    // One marker/structure per resolved zone origin, created lazily by index.
    private markerParticles: ParticleID[] = [];
    private structures: CDOTA_BaseNPC[] = [];

    private lastVisionRefreshAt = -VISION_REFRESH_SECONDS;

    constructor(
        private readonly triggerName: string = "archer_wars_shop_zone",
        private readonly radius: number = DEFAULT_SHOP_ZONE_RADIUS,
        /** Teams granted permanent shop vision (GameMode passes FFA_TEAMS). */
        private readonly visionTeams: readonly DotaTeam[] = [],
    ) {
        if (IsServer()) {
            this.timerName = Timers.CreateTimer(POLL_INTERVAL_SECONDS, () => this.poll());
        }
    }

    stop(): void {
        if (this.timerName) Timers.RemoveTimer(this.timerName);
        // Ground rings are CUSTOMORIGIN particles with no parent entity — they
        // outlive the system unless explicitly destroyed AND released.
        for (const particle of this.markerParticles) {
            if (particle === undefined) continue;
            ParticleManager.DestroyParticle(particle, false);
            ParticleManager.ReleaseParticleIndex(particle);
        }
        this.markerParticles = [];
        for (const structure of this.structures) {
            if (structure !== undefined && !structure.IsNull()) structure.RemoveSelf();
        }
        this.structures = [];
    }

    isPlayerInside(playerId: PlayerID): boolean {
        return this.insidePlayers.has(playerId);
    }

    private poll(): number {
        const origins = this.resolveShopOrigins();
        const nowInside = new Set<PlayerID>();

        // visionTeams.length check FIRST: unit tests construct ShopZone without
        // vision teams and provide no GameRules global — the short-circuit keeps
        // GetGameTime out of that path entirely.
        const refreshVision = this.visionTeams.length > 0 && this.shouldRefreshVision();

        for (let i = 0; i < origins.length; i++) {
            // Snap visuals to the surface: the interior is flat field (z=128)
            // everywhere post-flatten, matching the fallback origins, but the
            // real surface is still authoritative once Hammer triggers exist.
            const grounded = GetGroundPosition(origins[i], undefined);
            this.ensureMarker(i, grounded);
            this.ensureStructure(i, grounded);

            if (refreshVision) {
                for (const team of this.visionTeams) {
                    AddFOWViewer(team, grounded, SHOP_VISION_RADIUS, VISION_VIEWER_DURATION, false);
                }
            }

            // Reference team doesn't matter for filtering: BOTH combined with any
            // single reference team returns friendly-to-it + enemy-to-it, which is
            // every unit regardless of actual team — needed here since Archer Wars
            // FFA puts every player on their own team (see GameMode.ts's FFA_TEAMS).
            const units = FindUnitsInRadius(
                DotaTeam.NEUTRALS,
                grounded,
                undefined,
                this.radius,
                UnitTargetTeam.BOTH,
                UnitTargetType.HERO,
                UnitTargetFlags.NONE,
                FindOrder.ANY,
                false,
            );

            // A player inside ANY zone counts as inside — the union across zones.
            for (const unit of units) {
                if (!unit.IsRealHero()) continue;
                // Owner-less heroes (illusions/spawned units) would net-table
                // under key "-1" and grant shop access to a non-player.
                const ownerId = unit.GetPlayerOwnerID();
                if (ownerId < 0) continue;
                nowInside.add(ownerId);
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

    /** True once per VISION_REFRESH_SECONDS window (and arms the next window). */
    private shouldRefreshVision(): boolean {
        const now = GameRules.GetGameTime();
        if (now - this.lastVisionRefreshAt < VISION_REFRESH_SECONDS) return false;
        this.lastVisionRefreshAt = now;
        return true;
    }

    /**
     * Persistent gold ground ring at the zone edge so players can SEE where
     * the shop is (2026-07-05 playtest: nothing marked it — "cannot see where
     * the shop is"). range_display takes the radius on CP1.x. Created once,
     * lazily from poll(), because the origin may come from the Hammer entity
     * which need not exist at construction time.
     */
    private ensureMarker(index: number, origin: Vector): void {
        if (this.markerParticles[index] !== undefined) return;
        const particle = ParticleManager.CreateParticle(
            "particles/ui_mouseactions/range_display.vpcf",
            ParticleAttachment.CUSTOMORIGIN,
            undefined,
        );
        ParticleManager.SetParticleControl(particle, 0, origin);
        ParticleManager.SetParticleControl(particle, 1, Vector(this.radius, 0, 0));
        this.markerParticles[index] = particle;
    }

    /**
     * Spawns a single visible shop landmark (`npc_archer_shop`) at the ring's
     * centre so the shop is more than a flat ground decal (2026-07-05/07-06
     * playtest: "no shop NPC/structure, only a green ring"). Created lazily from
     * poll() for the same reason as the marker (origin may resolve late), and
     * made invulnerable + phased + zero-hull so it can never block the walkway
     * through the ring. Server-only — units don't exist client-side.
     */
    private ensureStructure(index: number, origin: Vector): void {
        if (!IsServer()) return;
        if (this.structures[index] !== undefined && !this.structures[index].IsNull()) return;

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
        this.structures[index] = unit;
    }

    private resolveShopOrigins(): Vector[] {
        // Collect EVERY placed shop-zone entity (Hammer can drop more than one):
        // Entities.FindByName chains from the previous handle to iterate.
        const origins: Vector[] = [];
        let handle = Entities.FindByName(undefined, this.triggerName);
        while (handle) {
            origins.push(handle.GetAbsOrigin());
            handle = Entities.FindByName(handle, this.triggerName);
        }
        if (origins.length > 0) return origins;

        // Hammer entities not placed yet: instead of silently returning nothing
        // every tick (leaving the shop zones permanently empty and un-diagnosable),
        // fall back to the arena manifest's shop points so the zones are functional,
        // and warn exactly once.
        if (!this.warnedMissingEntity) {
            this.warnedMissingEntity = true;
            print(
                `[ShopZone] no "${this.triggerName}" entities found — using arena-manifest ` +
                    `shopPoints() fallback. Place the triggers in the Hammer map to set the ` +
                    `real shop locations.`,
            );
        }
        return shopPoints().map(p => Vector(p[0], p[1], FALLBACK_ORIGIN_Z) as Vector);
    }

    private syncNetTable(playerId: PlayerID, insideShopZone: boolean): void {
        CustomNetTables.SetTableValue("archer_wars_shop", tostring(playerId), { insideShopZone });
    }
}
