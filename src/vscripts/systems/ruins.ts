import { ARENA } from "../lib/arenaManifest";

/**
 * Stock ruin models — cosmetic mirror of mapgen/ruins.py's RUIN_MODELS.
 * VERIFIED present in retail pak01_dir.vpk 2026-07-09 (the earlier guessed
 * paths did not exist and logged ERROR_FILEOPEN). Model ASSIGNMENT is NOT
 * required to match python's hash-based pick 1:1 (which model renders is
 * cosmetic, not a gameplay/blocking concern); what must never drift is the
 * ruin CENTER/RADIUS, which both sides read unchanged from ARENA.ruins /
 * arena.json (see arenaManifest.ts).
 */
export const RUIN_MODELS = [
    "models/props_structures/bad_barracks_stones001.vmdl",
    "models/props_structures/bad_barracks_stones003.vmdl",
    "models/props_structures/bad_barracks_stones005.vmdl",
    "models/props_structures/bad_buildingwall002.vmdl",
    "models/props_structures/bad_buildingwall004.vmdl",
    "models/props_structures/bad_column001_broken001.vmdl",
] as const;

/**
 * Pure placement contract: one entry per ARENA.ruins, giving the model and
 * world (x, y) each blocker circle corresponds to. NO game API — safe to
 * unit-test on Mac, imports nothing but arenaManifest.
 *
 * Wiring decision (Phase 2 Task 9, War3-fidelity 2026-07-09 — "determine
 * whether ruin visual props come from the compiled map or must be
 * runtime-spawned"): ruin props come from the COMPILED MAP, not a runtime
 * spawn. mapgen/ruins.py + mapgen/genmap.py emit every ARENA.ruins entry as
 * a real `ent_dota_tree`-class CMapEntity at map-build time — the exact
 * mechanism mapgen/trees.py + genmap.py already use for trees (proven
 * end-to-end on the VM 2026-07-05: collision + fog-of-war blocking +
 * destructible, all native to that entity class). Dota's engine derives
 * fog-of-war blocking from that compiled geometry automatically; there is no
 * separate scriptable "vision blocker" API anywhere in this codebase to call
 * at runtime. The only vision-related runtime call that DOES exist —
 * `AddFOWViewer`, used by systems/shopZone.ts, abilities/archer_locate.ts,
 * items/item_archer_ward.ts — GRANTS vision to a team; it does not block
 * line-of-sight, so calling it here to "block vision" would be semantically
 * wrong (inventing a mechanism that doesn't exist, which the plan's own
 * Task 9 explicitly says not to do). Trees get zero runtime engine calls for
 * exactly the same reason (grep confirms no `ent_dota_tree`/prop-spawn call
 * anywhere under src/vscripts); ruins follow suit.
 *
 * Net effect: this helper has no IsServer()-guarded engine-call site today.
 * It exists as the Mac-testable drift guard — arenaManifest.ts stays pure
 * (no game API), so the "one prop per ARENA.ruins" contract is verified
 * here instead, in a systems file, ready to feed a future runtime debug
 * overlay or VM-side prop-count assertion without needing to touch the
 * manifest.
 */
export function ruinPropSpawns(): { model: string; x: number; y: number }[] {
    return ARENA.ruins.map((ruin, i) => ({
        model: RUIN_MODELS[i % RUIN_MODELS.length],
        x: ruin.x,
        y: ruin.y,
    }));
}
