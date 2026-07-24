# Archer Wars

A skillshot arena for Dota 2 — rebuilt from public archives with [Claude Code](https://claude.com/claude-code).

The original *Archer Wars* was a Dota 2 custom game by **Viggzta** and **Druffe**, itself a port of the Warcraft III arena **Archer Wars: Legacy** by **cleeezzz**. Steam moderation removed the Workshop item and it was gone — no source, no fork, no mirror. This is a clean-room reconstruction of that game, built from Wayback captures, a fan wiki, a 2015 dev snapshot, and the original 2010 WC3 map's own data tables. It's a ten-player free-for-all where every shot is a projectile you can dodge, and the first archer to 20 kills wins.

## What's in the game

- **Seven archers** — four base classes (Assault, Sniper, Shadow, Demolitionist) plus three unlocked through progression — each with a six-slot skillshot kit (Q/W/E/D/F/R): hooks, spread shots, explosive arrows, comet volleys, fades, and radar reveals.
- **A 19-item shop** — gems, crit and lifesteal upgrades, movement boots, and three elemental bows (fire, frost, lightning) that fuse into a single Elemental Bow whose arrows roll every element at once.
- **Comeback economy** — no gold is lost on death and players who fall behind gain catch-up experience, so a bad opening never ends the match.
- **Persistent progression** — kills bank across matches into tiers that unlock the three advanced archers.
- **A bot engine** — perception, a threat registry, dodge geometry, aim error, target scoring, and a shopping brain, across four difficulty tiers (easy / medium / hard / unfair). The bots play full matches on their own; they're also how the game tests itself.

## Built with Claude Code

The entire game — TypeScript-to-Lua gameplay, Panorama UI, bot AI, a procedural map generator, and a video quality gate — was written with Claude Code over roughly **ten days**. The commit log was deliberately left unedited, because the corrections are the interesting part:

- **274 commits** on `main` (measured over the ten-day build window, one author)
- **86 fix commits** — almost none of them "I wrote a bug"; overwhelmingly "the engine does not behave the way its documentation, examples, or common sense suggest"
- **306 human prompts** driving **2,576 agent actions**

Building on a closed, sparsely documented engine, the failure mode is usually silence rather than a stack trace: heroes that don't spawn, purchases that no-op, tooltips that never appear. Every one of those became a commit, and the commits are the map of where the traps are. The full method — landmine catalog, evidence-based process, and the autonomous test rig — lives in a companion repo:

**→ [carloslibardo/dota2-claude-playbook](https://github.com/carloslibardo/dota2-claude-playbook)** (playbook, reusable template, and testrig; the long-form write-up is in `article/`).

See [`docs/HISTORY.md`](docs/HISTORY.md) for the day-by-day build narrative, the twenty commits worth reading, and the milestone tags — every number there is checkable against the log.

## Repo tour

| Path | What's there |
|------|--------------|
| `src/vscripts/` | Game logic in TypeScript → compiled to Lua ([TypeScriptToLua](https://typescripttolua.github.io/)). Bot engine in `bots/`, match systems in `systems/`, unit-testable helpers in `lib/`. |
| `src/panorama/` | Panorama UI (pre-game panel, HUD) in TypeScript → compiled to JS. |
| `src/common/` | Shared type declarations between vscripts and panorama. |
| `game/`, `content/` | Dota addon directories — KV files, maps, assets. Compiled Lua/JS is gitignored. |
| `mapgen/` | A Python tool that rewrites Valve's map format directly — a mesh terrain generator with a radial FFA spawn ring and arena water/terrain painting. |
| `backend/` | A [Convex](https://convex.dev) backend for persistent cross-match progression and tiers. |
| `tests/`, `src/vscripts/lib/__tests__/` | Vitest unit tests over pure logic — run on any machine, no Dota required. |
| `docs/` | [`HISTORY.md`](docs/HISTORY.md) (build narrative), [`RUNNING.md`](docs/RUNNING.md) (play it yourself), [`PUBLISHING.md`](docs/PUBLISHING.md) (publish runbook), `research/` (the recovered dossier), `superpowers/` (spec/plan ledger), `specs/` (Spec Kit features). |

## Quickstart

```bash
bun install      # deps + postinstall symlinks (no-ops silently if Dota isn't installed)
bun run build    # TypeScript → Lua (tstl) + Panorama (tsc), in parallel
bun run test     # vitest — pure-logic unit tests, no engine needed
```

`bun install && bun run build && bun run test` passes on macOS or Linux with **no Dota 2 on the machine** — the installer detects the missing Steam install and skips the linking step.

Running the actual game needs **Windows + Dota 2 with Workshop Tools**: `bun run launch` opens the addon in tools mode. Full instructions, launch flags, and cheat commands are in [`docs/RUNNING.md`](docs/RUNNING.md). For hands-off verification, an autonomous GPU-VM rig plays the game and ships back evidence — see the [testrig](https://github.com/carloslibardo/dota2-claude-playbook/tree/main/testrig) in the playbook.

## How claims are verified

The engine fails silently and an agent can't feel when a game plays wrong, so nothing here is trusted on assertion. Bots play every build through to the win condition on a GPU VM, and any visual claim has to be backed by an extracted frame — a publish gate buys every item and casts every ability on camera, then films each effect landing. The standard is **"prove it, don't claim it"**: a passing test was never enough.

## Status

Playable and end-to-end proven — bots run full free-for-all matches to 20 kills, and every class, skill, and item has been exercised on video. A Steam Workshop release is upcoming.

## Credits & license

Original *Archer Wars* by **Viggzta** and **Druffe** (Dota 2); *Archer Wars: Legacy* by **cleeezzz** (Warcraft III), terrain by **Devrak** and **Rei**. This project is an independent, from-scratch reconstruction built from public archives — names, rules, and numbers were recovered and cited in [`docs/research/`](docs/research/); **no original code or game assets are reproduced or redistributed**.

The TypeScript-to-Lua toolchain and CI scaffold descend from ModDota's [`dota-2-typescript-template`](https://github.com/ModDota/TypeScriptAddonTemplate) lineage.

Licensed under [MIT](LICENSE).
