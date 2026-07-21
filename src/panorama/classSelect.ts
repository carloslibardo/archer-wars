// War3-legacy class-select overlay (original Archer Wars onboarding): there
// is no Dota hero-selection grid (the server forces everyone onto the default
// archer via SetCustomGameForceHero), so this full-screen overlay is how a
// player actually chooses their class. It appears as soon as the match is
// loading/live and stays until the player clicks a card; the server
// (`systems/classSelect.ts`) validates the pick, swaps the hero, and answers
// with `archer_wars_class_locked`, which hides the overlay for good.
(function () {
    const panel = $("#ClassSelectPanel");
    if (!panel) return;

    // Diagnostic logging is for the headless smoke / local tools runs only.
    const DEBUG = Game.IsInToolsMode();

    let locked = false;

    // Card panel id -> internal custom-hero unit name
    // (mirrors `systems/heroPick.ts#ALLOWED_ARCHER_HEROES`).
    const CARDS: { [panelId: string]: string } = {
        ClassCardAssault: "npc_dota_hero_windrunner",
        ClassCardSniper: "npc_dota_hero_mirana",
        ClassCardShadow: "npc_dota_hero_drow_ranger",
        ClassCardDemolitionist: "npc_dota_hero_clinkz",
    };

    for (const panelId of Object.keys(CARDS)) {
        const card = $("#" + panelId);
        if (!card) continue;
        card.SetPanelEvent("onactivate", () => {
            $.Msg(`[CS] click ${panelId} locked=${locked}`);
            if (locked) return;
            GameEvents.SendCustomGameEventToServer("archer_wars_class_select", {
                heroName: CARDS[panelId],
            });
            $.Msg(`[CS] sent archer_wars_class_select ${CARDS[panelId]}`);
        });
        $.Msg(`[CS] wired ${panelId}`);
    }

    // NOTE: no GameUI.SetMouseCallback here — a registered game-layer mouse
    // hook (even one that returns false) broke hover on the DEFAULT HUD:
    // ability tooltips never appeared while the debug hook from the
    // 2026-07-05 click investigation was installed. Card clicks go through
    // plain SetPanelEvent("onactivate") above, which needs no global hook.

    // Tier-locked cards: heroName + panel-ids of the two lock labels.
    //
    // THRESHOLDS ARE MIRRORED, NOT IMPORTED. The authority is
    // `src/vscripts/common/progression.ts` (TIERS + TIER_LOCKED_HEROES), but a
    // panorama file CANNOT import it: these files are loaded by hud.xml's
    // <scripts> block as PLAIN SCRIPTS, and a single `import` turns the tsc
    // output into an ES module (bare `import`/`export` statements the panorama
    // JS host cannot resolve); src/panorama/tsconfig.json's rootDir also
    // excludes src/vscripts. `lib/__tests__/panoramaTierThresholds.test.ts`
    // parses THIS table and fails if it drifts from progression.ts, so the
    // duplication cannot rot silently. Keep both in sync.
    const TIER_CARDS: {
        [panelId: string]: { heroName: string; tierName: string; atKills: number; progressLabelId: string; lockLabelId: string };
    } = {
        ClassCardRanger: { heroName: "npc_dota_hero_hoodwink", tierName: "Bronze", atKills: 25, progressLabelId: "ClassCardRangerProgress", lockLabelId: "ClassCardRangerLock" },
        ClassCardTrapper: { heroName: "npc_dota_hero_medusa", tierName: "Gold", atKills: 200, progressLabelId: "ClassCardTrapperProgress", lockLabelId: "ClassCardTrapperLock" },
        ClassCardDeadeye: { heroName: "npc_dota_hero_sniper", tierName: "Diamond", atKills: 500, progressLabelId: "ClassCardDeadeyeProgress", lockLabelId: "ClassCardDeadeyeLock" },
    };

    function myProgress(): { lifetimeKills: number; unlocks: Record<string, 1> } | undefined {
        const entry = CustomNetTables.GetTableValue("archer_wars_progress", String(Players.GetLocalPlayer()));
        if (!entry) return undefined;
        return { lifetimeKills: entry.lifetimeKills, unlocks: entry.unlocks || {} };
    }

    function refreshTierCards(): void {
        const progress = myProgress();
        for (const panelId of Object.keys(TIER_CARDS)) {
            const card = $("#" + panelId);
            if (!card) continue;
            const meta = TIER_CARDS[panelId];
            const unlocked = !!(progress && progress.unlocks[meta.heroName]);
            card.SetHasClass("ClassSelect__Card_Locked", !unlocked);
            const label = $("#" + meta.progressLabelId) as LabelPanel | null;
            if (label) {
                label.text = unlocked ? "" : `Your lifetime kills: ${progress ? progress.lifetimeKills : 0} / ${meta.atKills}`;
            }
            // The lock headline was hardcoded in hud.xml with its own copy of
            // the threshold — rewrite it from TIER_CARDS so there is exactly
            // one number to keep in sync per tier.
            const lockLabel = $("#" + meta.lockLabelId) as LabelPanel | null;
            if (lockLabel) {
                lockLabel.text = `Unlock at ${meta.tierName} — ${meta.atKills} lifetime kills`;
            }
        }
    }

    for (const panelId of Object.keys(TIER_CARDS)) {
        const card = $("#" + panelId);
        if (!card) continue;
        card.SetPanelEvent("onactivate", () => {
            $.Msg(`[CS] click ${panelId} locked=${locked}`);
            if (locked) return;
            const meta = TIER_CARDS[panelId];
            const progress = myProgress();
            if (!progress || !progress.unlocks[meta.heroName]) return; // locked: click is inert (server would deny anyway)
            GameEvents.SendCustomGameEventToServer("archer_wars_class_select", { heroName: meta.heroName });
            $.Msg(`[CS] sent archer_wars_class_select ${meta.heroName}`);
        });
        $.Msg(`[CS] wired ${panelId}`);
    }

    CustomNetTables.SubscribeNetTableListener("archer_wars_progress", () => refreshTierCards());
    refreshTierCards();

    function lockIn(): void {
        locked = true;
        panel!.visible = false;
    }

    GameEvents.Subscribe("archer_wars_class_locked", () => lockIn());

    // Net-table backstop: the confirmation event is fire-once and can land
    // before this HUD finishes loading (seen in the headless smoke), so the
    // server also persists the lock as state — check it now and on change.
    function checkLockedTable(): void {
        const entry = CustomNetTables.GetTableValue("archer_wars_class", String(Players.GetLocalPlayer()));
        if (entry) lockIn();
    }
    CustomNetTables.SubscribeNetTableListener("archer_wars_class", (_table, key) => {
        if (key === String(Players.GetLocalPlayer())) lockIn();
    });

    function updateVisibility(): void {
        checkLockedTable();
        // Spectators (unseated clients — e.g. the headless smoke's local
        // client after bots fill every slot) have no class to pick.
        const localId = Players.GetLocalPlayer();
        const isSeatedPlayer = localId !== -1 && Players.IsValidPlayerID(localId);
        const state = Game.GetState();
        panel!.visible =
            !locked &&
            isSeatedPlayer &&
            state >= DOTA_GameState.DOTA_GAMERULES_STATE_PRE_GAME &&
            state < DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME;
    }

    GameEvents.Subscribe("dota_game_state_change", () => updateVisibility());

    // Poll backstop: the lock can be written to the net table during a window
    // with no `dota_game_state_change` (e.g. an auto-pick landing mid-PRE_GAME,
    // seen in the headless smoke) and the subscribe listener can miss a write
    // that lands before this HUD finishes loading. Re-evaluating on a light
    // 0.25s schedule closes both races; it stops itself once the pick locks.
    let pollTick = 0;
    function poll(): void {
        updateVisibility();
        // Diagnostic heartbeat (~2s): every input to the visibility decision,
        // so a headless smoke log shows exactly why the overlay is shown/hidden.
        // Tools-mode only — in a retail match this is pure console spam.
        if (DEBUG && pollTick % 8 === 0) {
            const localId = Players.GetLocalPlayer();
            const entry = CustomNetTables.GetTableValue("archer_wars_class", String(localId));
            $.Msg(
                `[CS] localId=${localId} valid=${Players.IsValidPlayerID(localId)} ` +
                    `state=${Game.GetState()} entry=${entry ? entry.heroName : "none"} ` +
                    `locked=${locked} visible=${panel!.visible}`,
            );
        }
        pollTick++;
        // Terminal conditions: the pick is locked (the race this poll exists to
        // close is over) OR the match reached POST_GAME (no pick is possible
        // any more). Previously only `locked` stopped it, so an unseated
        // spectator client re-scheduled this 4x/second for the whole match and
        // on past the end screen.
        if (locked || Game.GetState() >= DOTA_GameState.DOTA_GAMERULES_STATE_POST_GAME) return;
        $.Schedule(0.25, poll);
    }
    poll();

    // The subtitle states the win condition, so it must track GameMode.ts's
    // effective KILLS_TO_WIN (an e2e run lowers it via `archer_wars_e2e_kills`)
    // instead of the literal baked into hud.xml, which is only the fallback for
    // "net table not published yet". Same plumbing killboard.ts/localHud.ts use.
    const DEFAULT_KILLS_TO_WIN = 20;
    const subtitleLabel = $("#ClassSelectSubtitle") as LabelPanel | null;

    function renderSubtitle(): void {
        if (!subtitleLabel) return;
        const row = CustomNetTables.GetTableValue("archer_wars_rules", "match");
        const value = row ? row.killsToWin : undefined;
        const target = typeof value === "number" && value > 0 ? value : DEFAULT_KILLS_TO_WIN;
        subtitleLabel.text = `First to ${target} kills wins. Pick your class — the arena is already live.`;
    }

    renderSubtitle();
    CustomNetTables.SubscribeNetTableListener("archer_wars_rules", () => renderSubtitle());
})();
