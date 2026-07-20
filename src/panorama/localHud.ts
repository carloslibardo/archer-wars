// Always-visible local-player strip: kills / kills-to-win, current archer,
// and a Locate cooldown readout (design spec §1's "innate radar").
(function () {
    // Fallback only — the effective target comes from the `archer_wars_rules`
    // net table (see killboard.ts for why it is plumbed rather than imported).
    const DEFAULT_KILLS_TO_WIN = 20;
    let killsToWin = DEFAULT_KILLS_TO_WIN;

    function readKillsToWin(): number {
        const row = CustomNetTables.GetTableValue("archer_wars_rules", "match");
        const value = row ? row.killsToWin : undefined;
        return typeof value === "number" && value > 0 ? value : DEFAULT_KILLS_TO_WIN;
    }
    const POLL_SECONDS = 0.2;
    const LOCATE_ABILITY_NAME = "archer_locate"; // src/vscripts/abilities/archer_locate.ts

    // Mirrors `src/vscripts/systems/heroPick.ts#ALLOWED_ARCHER_HEROES` /
    // `game/scripts/npc/npc_heroes_custom.txt`. Duplicated (not shared) since
    // these plain Panorama script files have no module system to import a
    // value from another file — see the Plan 3 doc for why.
    const ARCHER_DISPLAY_NAMES: { [internalName: string]: string } = {
        npc_dota_hero_windrunner: "Assault",
        npc_dota_hero_mirana: "Sniper",
        npc_dota_hero_drow_ranger: "Shadow",
        npc_dota_hero_clinkz: "Demolitionist",
        npc_dota_hero_hoodwink: "Ranger",
        npc_dota_hero_medusa: "Trapper",
        npc_dota_hero_sniper: "Deadeye",
    };

    const heroImage = $("#LocalHudHeroImage") as HeroImage;
    const archerNameLabel = $("#LocalHudArcherName") as LabelPanel;
    const killsLabel = $("#LocalHudKills") as LabelPanel;
    const locateBar = $("#LocalHudLocateBar") as ProgressBar;
    const locateTimeLabel = $("#LocalHudLocateTime") as LabelPanel;
    if (!heroImage || !archerNameLabel || !killsLabel || !locateBar || !locateTimeLabel) return;

    let kills = 0;
    const localPlayerKey = String(Players.GetLocalPlayer());

    function localHero(): { entIndex: EntityIndex; unitName: string } | undefined {
        const entIndex = Players.GetPlayerHeroEntityIndex(Players.GetLocalPlayer());
        if (!Entities.IsValidEntity(entIndex)) return undefined;
        const unitName = Entities.GetUnitName(entIndex);
        return unitName.length > 0 ? { entIndex, unitName } : undefined;
    }

    function tick(): void {
        const hero = localHero();

        if (hero) {
            heroImage.heroname = hero.unitName;
            archerNameLabel.text = ARCHER_DISPLAY_NAMES[hero.unitName] ?? "Archer";

            const locateAbility = Entities.GetAbilityByName(hero.entIndex, LOCATE_ABILITY_NAME);
            if (Entities.IsValidEntity(locateAbility)) {
                const length = Abilities.GetCooldownLength(locateAbility);
                const remaining = Abilities.GetCooldownTimeRemaining(locateAbility);
                locateBar.max = length > 0 ? length : 1;
                locateBar.value = length > 0 ? Math.max(0, length - remaining) : 1;
                locateTimeLabel.text = remaining > 0.05 ? `${Math.ceil(remaining)}s` : "Ready";
            }
        } else {
            archerNameLabel.text = "—";
            locateTimeLabel.text = "—";
        }

        killsLabel.text = `${kills} / ${killsToWin} kills`;
    }

    killsToWin = readKillsToWin();
    CustomNetTables.SubscribeNetTableListener("archer_wars_rules", () => {
        killsToWin = readKillsToWin();
        tick();
    });

    const initial = CustomNetTables.GetTableValue("archer_wars_score", localPlayerKey);
    if (initial) kills = initial.kills;

    CustomNetTables.SubscribeNetTableListener("archer_wars_score", (_table, key, value) => {
        if (String(key) === localPlayerKey) kills = value.kills;
        tick();
    });

    (function pollTick() {
        tick();
        $.Schedule(POLL_SECONDS, pollTick);
    })();
})();
