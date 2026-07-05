// Host-only pre-game bot-setup panel (Archer Wars FFA). The host (first
// connected human -- same rule as `systems/difficultyChat.ts`) chooses whether
// to fill empty FFA slots with bots, how many, and at what difficulty, BEFORE
// the horn. Each control rides a CustomGameEvent to the server, which mirrors
// the live config back into the `archer_wars_bot_config` net table (key
// "state"); the engine seats the bots off that config at GAME_IN_PROGRESS
// (see `systems/e2eBots.ts` startFill / botEngine difficulty read).
//
// State (net table), not a fire-once event, is the source of truth: a late-
// loading HUD still reflects the current config, and a non-host client reads
// `hostPlayerId` to hide the panel entirely. Like every panel here this file
// is a top-level IIFE so its names never collide in the shared JS global.
(function () {
    const panel = $("#BotSelectPanel");
    if (!panel) return;
    panel.AddClass("BotSelect");

    const MIN_COUNT = 0;
    const MAX_COUNT = 9;
    const DIFFICULTY_LABELS = ["Easy", "Medium", "Hard", "Unfair"];

    // Local mirror of the host-chosen config: seeded from the net table, then
    // updated optimistically on click and re-synced when the server echoes.
    let fill = true;
    let count = 0;
    let difficulty = 1;
    // Host clicked "Done": hide for the rest of the pre-horn window. Local
    // only — every control already saved server-side on click, so dismissing
    // loses nothing.
    let dismissed = false;

    // ---- build the controls once ($.CreatePanel, shopPanel.ts-style) -------
    const title = $.CreatePanel("Label", panel, "BotSelectTitle");
    title.AddClass("BotSelect__Title");
    title.text = "Bot Setup";

    const subtitle = $.CreatePanel("Label", panel, "BotSelectSubtitle");
    subtitle.AddClass("BotSelect__Subtitle");
    subtitle.text = "Host only — set before the horn.";

    // Fill toggle row.
    const fillRow = $.CreatePanel("Panel", panel, "BotSelectFillRow");
    fillRow.AddClass("BotSelect__Row");
    const fillRowLabel = $.CreatePanel("Label", fillRow, "BotSelectFillLabel");
    fillRowLabel.AddClass("BotSelect__RowLabel");
    fillRowLabel.text = "Fill empty slots with bots";
    const fillToggle = $.CreatePanel("Button", fillRow, "BotSelectFillToggle");
    fillToggle.AddClass("BotSelect__Toggle");
    const fillToggleLabel = $.CreatePanel("Label", fillToggle, "BotSelectFillToggleLabel");
    fillToggleLabel.AddClass("BotSelect__ToggleLabel");

    // Count stepper row (- / value / +).
    const countRow = $.CreatePanel("Panel", panel, "BotSelectCountRow");
    countRow.AddClass("BotSelect__Row");
    const countRowLabel = $.CreatePanel("Label", countRow, "BotSelectCountLabel");
    countRowLabel.AddClass("BotSelect__RowLabel");
    countRowLabel.text = "Number of bots";
    const stepper = $.CreatePanel("Panel", countRow, "BotSelectStepper");
    stepper.AddClass("BotSelect__Stepper");
    const countMinus = $.CreatePanel("Button", stepper, "BotSelectCountMinus");
    countMinus.AddClass("BotSelect__StepBtn");
    const countMinusLabel = $.CreatePanel("Label", countMinus, "BotSelectCountMinusLabel");
    countMinusLabel.AddClass("BotSelect__StepBtnLabel");
    countMinusLabel.text = "−";
    const countValue = $.CreatePanel("Label", stepper, "BotSelectCountValue");
    countValue.AddClass("BotSelect__CountValue");
    const countPlus = $.CreatePanel("Button", stepper, "BotSelectCountPlus");
    countPlus.AddClass("BotSelect__StepBtn");
    const countPlusLabel = $.CreatePanel("Label", countPlus, "BotSelectCountPlusLabel");
    countPlusLabel.AddClass("BotSelect__StepBtnLabel");
    countPlusLabel.text = "+";

    // Difficulty selector row (Easy / Medium / Hard / Unfair).
    const diffRow = $.CreatePanel("Panel", panel, "BotSelectDiffRow");
    diffRow.AddClass("BotSelect__Row");
    const diffRowLabel = $.CreatePanel("Label", diffRow, "BotSelectDiffLabel");
    diffRowLabel.AddClass("BotSelect__RowLabel");
    diffRowLabel.text = "Difficulty";
    const diffContainer = $.CreatePanel("Panel", diffRow, "BotSelectDiffButtons");
    diffContainer.AddClass("BotSelect__Diffs");
    const diffBtns: Button[] = [];
    for (let i = 0; i < DIFFICULTY_LABELS.length; i++) {
        const btn = $.CreatePanel("Button", diffContainer, "BotSelectDiff" + i);
        btn.AddClass("BotSelect__Diff");
        const lbl = $.CreatePanel("Label", btn, "BotSelectDiffText" + i);
        lbl.AddClass("BotSelect__DiffLabel");
        lbl.text = DIFFICULTY_LABELS[i];
        diffBtns.push(btn);
    }

    // Done row — every control saves on click, so this only dismisses the
    // panel; the hint makes that contract visible to the host.
    const doneRow = $.CreatePanel("Panel", panel, "BotSelectDoneRow");
    doneRow.AddClass("BotSelect__DoneRow");
    const doneHint = $.CreatePanel("Label", doneRow, "BotSelectDoneHint");
    doneHint.AddClass("BotSelect__DoneHint");
    doneHint.text = "Choices save instantly.";
    const doneBtn = $.CreatePanel("Button", doneRow, "BotSelectDone");
    doneBtn.AddClass("BotSelect__Done");
    const doneBtnLabel = $.CreatePanel("Label", doneBtn, "BotSelectDoneLabel");
    doneBtnLabel.AddClass("BotSelect__DoneLabel");
    doneBtnLabel.text = "Done";

    // ---- render (paint local state onto the controls) ---------------------
    function render(): void {
        fillToggleLabel.text = fill ? "On" : "Off";
        fillToggle.SetHasClass("BotSelect__Toggle_On", fill);
        countValue.text = String(count);
        // Count/difficulty are moot when fill is off (no bots will seat), so
        // grey them out to make the dependency obvious.
        countMinus.enabled = fill && count > MIN_COUNT;
        countPlus.enabled = fill && count < MAX_COUNT;
        for (let i = 0; i < diffBtns.length; i++) {
            diffBtns[i].SetHasClass("BotSelect__Diff_Selected", i === difficulty);
            diffBtns[i].enabled = fill;
        }
    }

    // ---- wire clicks (optimistic local update + server round-trip) --------
    fillToggle.SetPanelEvent("onactivate", () => {
        const next = !fill;
        GameEvents.SendCustomGameEventToServer("archer_wars_bot_set_fill", { enabled: next });
        fill = next;
        render();
    });
    countMinus.SetPanelEvent("onactivate", () => {
        if (!fill || count <= MIN_COUNT) return;
        const next = count - 1;
        GameEvents.SendCustomGameEventToServer("archer_wars_bot_set_count", { count: next });
        count = next;
        render();
    });
    countPlus.SetPanelEvent("onactivate", () => {
        if (!fill || count >= MAX_COUNT) return;
        const next = count + 1;
        GameEvents.SendCustomGameEventToServer("archer_wars_bot_set_count", { count: next });
        count = next;
        render();
    });
    for (let i = 0; i < diffBtns.length; i++) {
        const tier = i;
        diffBtns[i].SetPanelEvent("onactivate", () => {
            if (!fill) return;
            GameEvents.SendCustomGameEventToServer("archer_wars_bot_set_difficulty", { difficulty: tier });
            difficulty = tier;
            render();
        });
    }
    doneBtn.SetPanelEvent("onactivate", () => {
        dismissed = true;
        updateVisibility();
    });

    // ---- net-table state sync ---------------------------------------------
    function clamp(n: number, lo: number, hi: number): number {
        return n < lo ? lo : n > hi ? hi : n;
    }

    function applyConfig(): void {
        const cfg = CustomNetTables.GetTableValue("archer_wars_bot_config", "state");
        if (!cfg) return;
        fill = cfg.fill === 1;
        // Server stores -1 as the "fill all" sentinel (convar default); the
        // stepper only spans 0..9, so a negative mirror clamps to 0.
        count = clamp(cfg.count, MIN_COUNT, MAX_COUNT);
        difficulty = clamp(cfg.difficulty, 0, DIFFICULTY_LABELS.length - 1);
    }

    // ---- host gate + pre-horn visibility ----------------------------------
    function isHost(): boolean {
        const local = Players.GetLocalPlayer();
        const cfg = CustomNetTables.GetTableValue("archer_wars_bot_config", "state");
        // Once the server has published config, hostPlayerId is authoritative.
        if (cfg) return cfg.hostPlayerId === local;
        // Before the first write: bots only seat at GAME_IN_PROGRESS, so pre-
        // horn the first valid player id is the first connected human = the
        // host (mirrors systems/difficultyChat.ts#hostPlayerId).
        for (let id = 0; id < 24; id++) {
            const pid = id as PlayerID;
            if (Players.IsValidPlayerID(pid)) return pid === local;
        }
        return false;
    }

    function updateVisibility(): void {
        const local = Players.GetLocalPlayer();
        const seated = local !== -1 && Players.IsValidPlayerID(local);
        const state = Game.GetState();
        const preHorn =
            state >= DOTA_GameState.DOTA_GAMERULES_STATE_HERO_SELECTION &&
            state < DOTA_GameState.DOTA_GAMERULES_STATE_GAME_IN_PROGRESS;
        panel!.visible = !dismissed && seated && isHost() && preHorn;
    }

    applyConfig();
    render();
    updateVisibility();

    CustomNetTables.SubscribeNetTableListener("archer_wars_bot_config", (_table, key) => {
        if (key !== "state") return;
        applyConfig();
        render();
        updateVisibility();
    });

    GameEvents.Subscribe("dota_game_state_change", () => updateVisibility());

    // Poll backstop: the config write / state change can land in a window with
    // no `dota_game_state_change` reaching this HUD (same pre-game race the
    // class-select overlay guards against). Re-evaluate lightly until the
    // horn, then stop the loop.
    function poll(): void {
        updateVisibility();
        if (Game.GetState() < DOTA_GameState.DOTA_GAMERULES_STATE_GAME_IN_PROGRESS) {
            $.Schedule(0.5, poll);
        }
    }
    poll();
})();
