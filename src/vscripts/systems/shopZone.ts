import { registerEntityFunction } from "../lib/dota_ts_adapter";

declare global {
    interface CustomNetTableDeclarations {
        archer_wars_shop: Record<string, { insideShopZone: boolean }>;
    }
}

/**
 * The center shop zone — design spec: "physical zone at map center, always
 * visible and exposed — deliberate ambush bait." This system only tracks
 * who's standing inside a trigger brush named `archer_wars_shop_zone` (to be
 * placed in the Hammer map, per the design spec's Phase 7) and exposes that
 * via a net table.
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

    constructor(private readonly triggerName: string = "archer_wars_shop_zone") {
        registerEntityFunction("ShopZone_OnStartTouch", (event: TriggerStartTouchEvent) => this.onStartTouch(event));
        registerEntityFunction("ShopZone_OnEndTouch", (event: TriggerEndTouchEvent) => this.onEndTouch(event));
    }

    isPlayerInside(playerId: PlayerID): boolean {
        return this.insidePlayers.has(playerId);
    }

    private onStartTouch(event: TriggerStartTouchEvent): void {
        const unit = this.resolveHero(event);
        if (!unit) return;
        const playerId = unit.GetPlayerOwnerID();
        this.insidePlayers.add(playerId);
        this.syncNetTable(playerId, true);
    }

    private onEndTouch(event: TriggerEndTouchEvent): void {
        const unit = this.resolveHero(event);
        if (!unit) return;
        const playerId = unit.GetPlayerOwnerID();
        this.insidePlayers.delete(playerId);
        this.syncNetTable(playerId, false);
    }

    private resolveHero(event: TriggerStartTouchEvent | TriggerEndTouchEvent): CDOTA_BaseNPC | undefined {
        const unit = EntIndexToHScript(event.entindex_other) as CDOTA_BaseNPC | undefined;
        if (!unit || !unit.IsRealHero()) return undefined;
        return unit;
    }

    private syncNetTable(playerId: PlayerID, insideShopZone: boolean): void {
        CustomNetTables.SetTableValue("archer_wars_shop", tostring(playerId), { insideShopZone });
    }
}
