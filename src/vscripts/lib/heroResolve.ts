/**
 * The hero a player currently controls — works for BOTH humans and bots.
 *
 * Humans pick through hero-selection, so `PlayerResource.GetSelectedHeroEntity`
 * returns their hero. Fake-client bots are seated AFTER selection closes (the
 * instant grid-skip + `dota_create_fake_clients` at GAME_IN_PROGRESS) and get
 * their hero from `CreateHeroForPlayer`, which sets the player's ASSIGNED hero
 * but NOT its SELECTED hero. So `GetSelectedHeroEntity` is nil for every bot
 * (verified live 2026-07-05: 9 bots spawned via CreateHeroForPlayer, yet the
 * driver logged "driving 0 archer(s)" for the whole run). Prefer the selected
 * hero, fall back to the controller's assigned hero.
 */
export function heroForPlayer(playerId: PlayerID): CDOTA_BaseNPC_Hero | undefined {
    const selected = PlayerResource.GetSelectedHeroEntity(playerId);
    if (selected !== undefined && !selected.IsNull()) return selected;
    const player = PlayerResource.GetPlayer(playerId);
    if (player !== undefined) {
        const assigned = player.GetAssignedHero();
        if (assigned !== undefined && !assigned.IsNull()) return assigned;
    }
    // Bots spawned by CreateHeroForPlayer register NEITHER a selected nor an
    // assigned hero (verified live 2026-07-05: heroes fight and credit kills,
    // yet both accessors return nil, so the driver saw "driving 0 archer(s)").
    // The created hero does carry the correct player owner, so scan the live
    // hero list for it. HeroList is tiny (<= player count), so this is cheap.
    const count = HeroList.GetHeroCount();
    for (let i = 0; i < count; i++) {
        const hero = HeroList.GetHero(i);
        if (hero !== undefined && !hero.IsNull() && hero.GetPlayerOwnerID() === playerId) return hero;
    }
    return undefined;
}
