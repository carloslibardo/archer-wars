import { ALLOWED_ARCHER_HEROES } from "./heroPick";
import { TIER_LOCKED_HEROES } from "../common/progression";
import type { Progression } from "./progression";
import { heroForPlayer } from "../lib/heroResolve";

/**
 * War3-legacy class selection (original Archer Wars flow): the Dota
 * hero-selection grid is skipped entirely (`GameMode.configure` forces every
 * player onto the default archer via `SetCustomGameForceHero`), the match
 * starts immediately, and each player picks their archer class in-game from
 * the Panorama class-select overlay (`panorama/classSelect.ts`).
 *
 * A pick is one-shot: the first valid `archer_wars_class_select` locks the
 * player. Gold carries over on the hero swap; XP resets to 0 (everyone picks
 * at match start, before comeback XP matters).
 *
 * `systems/heroPick.ts` remains the post-spawn safety net that guarantees no
 * non-archer hero is ever playable regardless of how it appeared.
 */
export class ClassSelect {
    private readonly locked = new Set<PlayerID>();

    constructor(private readonly progression: Progression) {
        CustomGameEventManager.RegisterListener("archer_wars_class_select", (_userId, event) =>
            this.onSelect(event.PlayerID, event.heroName),
        );
    }

    public onSelect(playerId: PlayerID, heroName: string, bypassTierGate = false): void {
        if (playerId === undefined || playerId === -1) return;
        if (this.locked.has(playerId)) return;

        const isBase = (ALLOWED_ARCHER_HEROES as readonly string[]).includes(heroName);
        const isTierLocked = TIER_LOCKED_HEROES[heroName] !== undefined;
        if (!isBase && !isTierLocked) return; // not an archer at all
        // Server-side tier enforcement — a forged client event cannot pick a
        // class the profile hasn't unlocked (design spec §2). The bypass is
        // never reachable from the client event (see the listener above);
        // only forcePickForTest sets it, and that is tools-gated.
        if (isTierLocked && !bypassTierGate && !this.progression.isUnlockedFor(playerId, heroName)) {
            print(`ClassSelect: player ${playerId} DENIED locked class '${heroName}'`);
            return;
        }

        this.locked.add(playerId);

        // Custom heroes must be runtime-precached per player before spawning —
        // ReplaceHeroWith/CreateHeroForPlayer on an un-precached custom hero
        // fail with "unit ... is invalid" (map-load PrecacheUnitByNameSync is
        // not sufficient; verified live in smokes 8-9, 2026-07-05).
        PrecacheUnitByNameAsync(heroName, () => {
            // heroForPlayer, not GetSelectedHeroEntity: force-spawned and
            // bot-assigned players have a hero the SELECTED accessor never
            // returns, so this took the "heroless" branch for them and spawned
            // a SECOND hero via CreateHeroForPlayer (losing the player's gold
            // and leaving an orphan archer). Only spawn when neither accessor
            // nor the HeroList scan finds a hero (lib/heroResolve.ts).
            const current = heroForPlayer(playerId);
            if (!current || current.IsNull()) {
                // Late joiners have NO hero to replace: the instant grid skip
                // (SetCustomGameForceHero + 0s selection) closes hero assignment
                // before bot fill (`dota_bot_populate` at GAME_IN_PROGRESS) seats
                // its bots, and ReplaceHeroWith on a heroless player is a silent
                // no-op (run 6: 9 locks, 0 heroes, "driving 0 archer(s)").
                const owner = PlayerResource.GetPlayer(playerId);
                if (owner) {
                    print(`ClassSelect: spawning '${heroName}' for heroless player ${playerId}`);
                    CreateHeroForPlayer(heroName, owner);
                }
            } else if (current.GetUnitName() !== heroName) {
                const gold = PlayerResource.GetGold(playerId);
                print(`ClassSelect: replacing hero with '${heroName}' for player ${playerId}`);
                PlayerResource.ReplaceHeroWith(playerId, heroName, gold, 0);
            }
        }, playerId);
        print(`ClassSelect: player ${playerId} locked class '${heroName}'`);

        // Durable state for the overlay — survives the client loading after
        // the one-shot confirmation event below has already fired.
        CustomNetTables.SetTableValue("archer_wars_class", tostring(playerId), { heroName });

        const player = PlayerResource.GetPlayer(playerId);
        if (player) {
            CustomGameEventManager.Send_ServerToPlayer(player, "archer_wars_class_locked", { heroName });
        }
    }

    /**
     * Bot/e2e path: pick a random archer for a player that will never click
     * the Panorama overlay. Same lock + swap semantics as a human pick.
     */
    public autoPickRandom(playerId: PlayerID): void {
        if (this.locked.has(playerId)) return;
        const heroName = ALLOWED_ARCHER_HEROES[RandomInt(0, ALLOWED_ARCHER_HEROES.length - 1)];
        this.onSelect(playerId, heroName);
    }

    /**
     * e2e skills exercise: lock a SPECIFIC class for a bot, bypassing the
     * progression tier gate so the harness can cover the tier-locked kits
     * (Ranger/Trapper/Deadeye) on a fresh profile. Tools-only by design.
     */
    public forcePickForTest(playerId: PlayerID, heroName: string): void {
        if (!IsInToolsMode()) return;
        this.onSelect(playerId, heroName, true);
    }

    /**
     * e2e/tools only: dismiss the class-select overlay for seated HUMAN clients.
     * The desktop client in a headless smoke never clicks a card, so its
     * full-screen overlay persists and swallows the HUD/shop hover sweep that
     * proves tooltips render (2026-07-07: every hover shot caught the overlay,
     * not the ability/shop tooltip). Locks the overlay via the same net-table +
     * event a real pick uses, but WITHOUT swapping the hero — the client keeps
     * its force-hero'd default archer. Tools-gated: never runs in a live match.
     */
    public dismissOverlayForHumansForTest(): void {
        if (!IsInToolsMode()) return;
        for (let id = 0; id < 24; id++) {
            const playerId = id as PlayerID;
            if (!PlayerResource.IsValidPlayerID(playerId)) continue;
            if (PlayerResource.IsFakeClient(playerId)) continue; // fake clients have no overlay
            if (this.locked.has(playerId)) continue;
            this.locked.add(playerId);
            const hero = heroForPlayer(playerId);
            const heroName = hero ? hero.GetUnitName() : ALLOWED_ARCHER_HEROES[0];
            CustomNetTables.SetTableValue("archer_wars_class", tostring(playerId), { heroName });
            const player = PlayerResource.GetPlayer(playerId);
            if (player) {
                CustomGameEventManager.Send_ServerToPlayer(player, "archer_wars_class_locked", { heroName });
            }
            print(`ClassSelect: [test] dismissed overlay for human ${playerId} (${heroName})`);
        }
    }
}
