# R8 root cause: one CSS keyframe error killed the entire Panorama HUD

**Date:** 2026-07-08
**Playtest:** R8 (Carlos, Mac) — "hover shows nothing on items 1–6 or skills; clicking shop shows no items; tired of this not working after R7."

## Verdict

Not a tooltip bug. A **fatal Panorama CSS parse error** aborted the whole custom
HUD layout, so *nothing* rendered — native ability bar, native tooltips, our
SKILLS pill, shop panel, and class-select overlay all failed together.

VM console.log (headless smoke, 2026-07-08 01:23):

```
[Panorama] ***** Parsing error on panorama\styles\custom_game\loadingScreen.css(47,1):
           Invalid @keyframe name (missing quotes or empty)
```

`content/panorama/styles/custom_game/loadingScreen.css` declared keyframes as
`@keyframes ArrowStreak { … }` with **unquoted** names. Source 2 Panorama
requires single-quoted keyframe names in both the `@keyframes` rule and the
`animation-name` reference (`@keyframes 'ArrowStreak'` / `animation-name:
'ArrowStreak';`). One parse error in a stylesheet included by `hud.xml` aborts
the entire `type="Hud"` CustomUIElement — and in Source 2 the whole HUD
(native + custom) is Panorama, so the top bar, minimap, and ability bar
vanished too. The smoke screenshot was a bare map: camera parked on the shop
obelisk, no HUD at all.

## Why it hid for a whole round

`loadingScreen.css` is new — added by the progression/ranking loading overlay
**after** R7. The smoke log shows its first-ever compile ("No Game File" →
recompile). So R7's Panorama worked (pill + the "black box" were visible); the
progression loading screen then landed with the keyframe error and silently
took down all Panorama. That is why R7's tooltip fixes looked like they did
nothing in R8 — the HUD never loaded to show them.

## Fix

Quote all four keyframe names in `loadingScreen.css` (declaration + reference):
`ArrowStreak`, `TitlePulse`, `PipGlow`, `PipBounce`. Content-only change; the
on-demand asset recompile at map load picks it up.

## Investigation notes (harness)

The headless GPU-VM smoke is a valid loop — it DOES reach
`DOTA_GAMERULES_STATE_PRE_GAME` and force-assigns player 0 a hero
(`SetCustomGameForceHero`); the "never started a match" read was wrong. Two
harness papercuts found and worth fixing:

1. **Wrong map.** Smoke launches `+dota_launch_custom_game archer_wars
   archer_wars` (flat 2.1 MB base map), not `archer_wars_gen` (4.7 MB terrain
   map). Visual/terrain checks must launch `_gen`.
2. **macOS tar pollution.** `tar -czf` from macOS injects AppleDouble `._*`
   files; `resourcecompiler` then dies with `Cannot compile a path with no
   base filename: …\._panorama`. Sync tar must set `COPYFILE_DISABLE=1`
   (or `--no-mac-metadata`). Not fatal — on-demand recompile at load still
   runs — but it makes the explicit `resourcecompiler` pass report 0 compiled.

## Guardrail idea

Add a build-time lint that fails on unquoted `@keyframes`/`animation-name` in
`content/panorama/styles/*.css`. A single bad stylesheet silently zeroing the
HUD is too costly to catch only in a headless screenshot.
