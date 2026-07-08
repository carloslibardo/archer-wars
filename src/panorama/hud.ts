// Root bootstrap for the "Hud" CustomUIElement (content/panorama/layout/custom_game/hud.xml).
// Each feature panel (killboard, localHud, shopPanel, heroPickHint, endScreen)
// is a separate file/IIFE included alongside this one — see hud.xml's
// <scripts> block. This file exists only to confirm the Hud loaded; it holds
// no panel-specific logic.
$.Msg("Archer Wars Hud loaded");

// Localization + hero-handle diagnostics, readable in the headless smoke's
// console log (2026-07-08 "empty skills card / empty item tooltip" report).
// Kept cheap: two probes at load, one delayed re-probe once heroes exist.
(function () {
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
