// Root bootstrap for the "Hud" CustomUIElement (content/panorama/layout/custom_game/hud.xml).
// Each feature panel (killboard, localHud, shopPanel, heroPickHint, endScreen)
// is a separate file/IIFE included alongside this one — see hud.xml's
// <scripts> block. This file exists only to confirm the Hud loaded; it holds
// no panel-specific logic.
$.Msg("Archer Wars Hud loaded");

// ---------------------------------------------------------------------------
// DEBUG INSTRUMENTATION GATE
//
// Everything below (AW-DIAG / AW-TIPDUMP / AW-TIPCHAIN / AW-HOVER / AW-ENTTIP)
// is forensic tooling kept deliberately in-tree: it is what diagnosed the
// 2026-07-08 loc-dictionary and native-tooltip outages and is the only probe
// available for the headless smoke. It is NOT free for players — it walks up
// to 4000 panels several times, dispatches real tooltip show/hide events into
// the live HUD, and polls the cursor every 2s for 4 minutes. Restricted to
// tools mode so retail clients pay nothing; the headless smoke on the VM runs
// with -tools, so the smoke log keeps every probe it had.
// ---------------------------------------------------------------------------
const AW_DEBUG_INSTRUMENTATION = Game.IsInToolsMode();

// Localization + hero-handle diagnostics, readable in the headless smoke's
// console log (2026-07-08 "empty skills card / empty item tooltip" report).
// Kept cheap: two probes at load, one delayed re-probe once heroes exist.
(function () {
    if (!AW_DEBUG_INSTRUMENTATION) return;
    function probe(tag: string): void {
        const bare = $.Localize("DOTA_Tooltip_ability_archer_arrow");
        const hashed = $.Localize("#DOTA_Tooltip_ability_archer_arrow");
        const localPlayer = Players.GetLocalPlayer();
        const hero = Players.GetPlayerHeroEntityIndex(localPlayer);
        $.Msg(`AW-DIAG ${tag} locBare='${bare}' locHash='${hashed}' player=${localPlayer} heroIdx=${hero}`);
    }
    probe("boot");
    $.Schedule(30, () => probe("t+30"));
})();

// Native-tooltip layer forensics (2026-07-08 R7 playtest: loc dictionary now
// loads — kit card localizes — yet hovering the native ability bar still shows
// NOTHING, and an empty bordered box appears mid-left). These probes drive the
// native tooltip machinery programmatically so the headless smoke log shows
// (a) whether a tooltip container exists, (b) whether a plain TEXT tooltip
// renders, (c) whether an ABILITY tooltip renders for our custom ability vs a
// vanilla one. That splits "layer dead" from "our data breaks it".
(function () {
    if (!AW_DEBUG_INSTRUMENTATION) return;
    const MAX_NODES = 4000;

    function rootPanel(): Panel {
        let panel: Panel = $.GetContextPanel();
        let parent = panel.GetParent();
        while (parent) {
            panel = parent;
            parent = panel.GetParent();
        }
        return panel;
    }

    function labelText(panel: Panel): string {
        const asLabel = panel as Panel & { text?: string };
        return typeof asLabel.text === "string" ? asLabel.text.slice(0, 60) : "";
    }

    function dumpTooltipPanels(tag: string): void {
        const queue: Array<{ p: Panel; d: number }> = [{ p: rootPanel(), d: 0 }];
        let visited = 0;
        let found = 0;
        while (queue.length > 0 && visited < MAX_NODES) {
            const { p, d } = queue.shift()!;
            visited++;
            const id = p.id ?? "";
            if (id.toLowerCase().indexOf("tooltip") !== -1) {
                found++;
                $.Msg(
                    `AW-TIPDUMP ${tag} d=${d} id=${id} type=${p.paneltype} vis=${p.visible} ` +
                        `w=${p.actuallayoutwidth} h=${p.actuallayoutheight} kids=${p.GetChildCount()}`
                );
                for (let i = 0; i < p.GetChildCount(); i++) {
                    const child = p.GetChild(i)!;
                    $.Msg(
                        `AW-TIPDUMP ${tag}   child id=${child.id} type=${child.paneltype} vis=${child.visible} ` +
                            `w=${child.actuallayoutwidth} h=${child.actuallayoutheight} text='${labelText(child)}'`
                    );
                }
            }
            if (d < 8) {
                for (let i = 0; i < p.GetChildCount(); i++) queue.push({ p: p.GetChild(i)!, d: d + 1 });
            }
        }
        $.Msg(`AW-TIPDUMP ${tag} done found=${found} visited=${visited}`);
    }

    $.Schedule(31, () => {
        let chain = "";
        let p: Panel | null = $.GetContextPanel();
        while (p) {
            chain += `${p.id || p.paneltype || "?"} < `;
            p = p.GetParent();
        }
        $.Msg(`AW-TIPCHAIN ${chain}`);
        dumpTooltipPanels("pre");

        $.DispatchEvent("DOTAShowTextTooltip", $.GetContextPanel(), "AW text tooltip probe");
        $.Schedule(0.6, () => {
            dumpTooltipPanels("text");
            $.DispatchEvent("DOTAHideTextTooltip", $.GetContextPanel());

            $.DispatchEvent("DOTAShowAbilityTooltip", $.GetContextPanel(), "archer_arrow");
            $.Schedule(0.6, () => {
                dumpTooltipPanels("custom-ability");
                $.DispatchEvent("DOTAHideAbilityTooltip", $.GetContextPanel());

                $.DispatchEvent("DOTAShowAbilityTooltip", $.GetContextPanel(), "sniper_shrapnel");
                $.Schedule(0.6, () => {
                    dumpTooltipPanels("vanilla-ability");
                    $.DispatchEvent("DOTAHideAbilityTooltip", $.GetContextPanel());
                });
            });
        });
    });

    // Live hover forensics (2026-07-08 Mac playtest: programmatic tooltips all
    // RENDER — text/custom/vanilla/entity dumps above — and class-card CLICKS
    // land, yet hovering the real ability bar shows nothing). Every 2s for the
    // first 4 minutes, log the real cursor position, whether any tooltip is
    // currently mounted (Tooltips manager child count), and which of OUR
    // hittest-able panels contain the cursor. Reading the log after a manual
    // hover-the-bar session splits the remaining suspects:
    //   tipKids>0 while user sees nothing  -> tooltip mounts but never
    //     composites (launch-flag / comp-layer suspicion);
    //   tipKids=0 and over=[SomePanel]     -> that panel eats the hover;
    //   tipKids=0 and over=[]              -> bar never dispatches (input path).
    (function () {
        const WATCH_IDS = [
            "ShopPanel",
            "ClassSelectPanel",
            "LocalHudPanel",
            "KillboardPanel",
            "HeroPickHintPanel",
            "EndScreenPanel",
            "BotSelectPanel",
            "LoadingScreen",
        ];

        function tooltipManager(): Panel | null {
            // Walk down from the top-level root to the DOTATooltipManager.
            const queue: Panel[] = [rootPanel()];
            let visited = 0;
            while (queue.length > 0 && visited < MAX_NODES) {
                const p = queue.shift()!;
                visited++;
                if (p.paneltype === "DOTATooltipManager") return p;
                for (let i = 0; i < p.GetChildCount(); i++) queue.push(p.GetChild(i)!);
            }
            return null;
        }

        function contains(p: Panel, x: number, y: number): boolean {
            const pos = p.GetPositionWithinWindow();
            return (
                x >= pos.x &&
                y >= pos.y &&
                x <= pos.x + p.actuallayoutwidth &&
                y <= pos.y + p.actuallayoutheight
            );
        }

        let ticks = 0;
        let lastX = -1;
        let lastY = -1;
        const tips = tooltipManager();
        function pollHover(): void {
            ticks++;
            const cur = GameUI.GetCursorPosition();
            const moved = cur[0] !== lastX || cur[1] !== lastY;
            lastX = cur[0];
            lastY = cur[1];
            // Only log when the mouse actually moved since the last tick —
            // an idle cursor floods the log with identical lines.
            if (moved) {
                const over: string[] = [];
                for (const id of WATCH_IDS) {
                    const p = $(`#${id}`);
                    if (p && p.visible && contains(p, cur[0], cur[1])) {
                        over.push(`${id}(hit=${p.hittest})`);
                    }
                }
                const tipKids = tips ? tips.GetChildCount() : -1;
                $.Msg(
                    `AW-HOVER t=${ticks * 2}s cur=${cur[0]},${cur[1]} tipKids=${tipKids} over=[${over.join(" ")}]`
                );
            }
            if (ticks * 2 < 240) $.Schedule(2, pollHover);
        }
        $.Schedule(10, pollHover);
    })();

    // Entity-context probe — hovering the REAL ability bar goes through
    // DOTAShowAbilityTooltipForEntityIndex (level/cooldown/mana pulled from
    // the live entity), a different path than the name-only dispatch above.
    // If name-only renders but this one doesn't, the bar-hover mystery lives
    // in the entity path.
    $.Schedule(45, () => {
        const heroes = Entities.GetAllHeroEntities();
        let probed = false;
        for (const hero of heroes) {
            const ability = Entities.GetAbility(hero, 0);
            if (ability === -1) continue;
            const name = Abilities.GetAbilityName(ability);
            if (!name) continue;
            $.Msg(`AW-ENTTIP probing hero=${hero} ability=${name}`);
            $.DispatchEvent("DOTAShowAbilityTooltipForEntityIndex", $.GetContextPanel(), name, hero);
            probed = true;
            break;
        }
        if (!probed) {
            $.Msg(`AW-ENTTIP no hero with abilities found (heroes=${heroes.length})`);
            return;
        }
        $.Schedule(0.6, () => {
            dumpTooltipPanels("entity-ability");
            $.DispatchEvent("DOTAHideAbilityTooltip", $.GetContextPanel());
        });
    });
})();
