/**
 * Eagle Eye's "drops on death" clause — dossier: "drops on death" (identical
 * wording survives verbatim from the WC3 predecessor's "Clear Sight" item).
 * Called from `GameMode.onEntityKilled` (same `entity_killed` handler that
 * already exists for scoring) so there's a single source of death events.
 */
const DROPPABLE_ON_DEATH_ITEMS = ["item_eagle_eye"];

export function handleDeathDrops(killed: CDOTA_BaseNPC): void {
    if (!IsServer() || !killed.IsRealHero()) return;

    for (const itemName of DROPPABLE_ON_DEATH_ITEMS) {
        const item = killed.FindItemInInventory(itemName);
        if (!item) continue;

        killed.RemoveItem(item);
        CreateItemOnPositionSync(killed.GetAbsOrigin(), item);
    }
}
