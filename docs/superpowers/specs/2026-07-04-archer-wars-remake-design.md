# Archer Wars Remake — Design Spec

**Date:** 2026-07-04
**Status:** Approved by Carlos (brainstorming session, 2026-07-04)
**Target:** Full-parity reimplementation of the removed Dota 2 custom game "Archer Wars" (Viggzta + Druffe, Workshop ID 358561265) as a new Dota 2 Source 2 custom game.

## Decisions (locked)

| Decision | Choice |
|---|---|
| Platform | Dota 2 custom game (Source 2 Workshop Tools) |
| Scope | Full clone — feature parity with the original in v1 |
| Code architecture | TypeScriptToLua (ModDota `dota-ts-addon-template`), TSX Panorama UI |
| Dev/test environment | Cloud Windows VM with GPU (GCP, Windows Server 2022 + NVIDIA L4) |
| Repo | `~/carlos/projects/archer-wars`, GitHub under `carloslibardo`, email `<author-email>` |

## 1. Game specification

Sources: Fandom wiki (dota2customgame.fandom.com/wiki/Archer_Wars), Wayback snapshot of the Workshop page (2016), Workshop comments. Raw captures in `docs/research/`.

- **Mode:** Free-for-all, 10 players, first to 20 kills wins. A second, smaller 5-player map exists for parity ("multiple maps" — a "forest oasis" variant and a "5 player map" are referenced in comments).
- **Combat:** Skillshot linear-projectile arrows only; no right-click auto-attack damage. Fast, instakill-leaning time-to-kill.
- **Archer classes:** **4 selectable archers** — corrected from the leaked Jun-2015 source mirror (`rmwxiong/Dota-2-Archer-Wars`), which supersedes the earlier "5" estimate: **Assault** (Windrunner), **Sniper** (Mirana), **Shadow** (Drow Ranger), **Demolitionist** (Clinkz). All 480 hp / 100 mana / 290 ms, right-click ≈0 dmg (skillshot-only). Shared kit: Fade (dodge), Locate (reveal-all radar pulse), Holy Arrow/Comet (all but Shadow). The WC3 predecessor "Archer Wars: Legacy" (by cleeezzz) had 6 richer classes and serves as lineage reference. Final post-2016 roster count is DESIGN-FRESH (source is only a 4-month snapshot).
- **Ability progression:** base arrow (Q) → learnable/upgradable second arrow type → cloaked scout bird (map vision tool) → flaming boulder (powerful ult).
- **Innate radar:** every ~10 s cooldown, briefly (~1–2 s) reveals the location of all players. Anti-hide-and-seek mechanic.
- **Economy:** gold from kills; **no gold loss on death**; passive catch-up XP for trailing players (comeback design).
- **Shop:** physical zone at map center, always visible and exposed — deliberate ambush bait. **19 custom items**: wards, special arrow upgrades (e.g., reinforced bow), boots, etc. Exact list is a data gap (§2).

## 2. Data gaps and Phase 0 deep-scrape

The original is removed from the Workshop. Remaining public sources, to be scraped autonomously at the start of implementation:

1. Wayback Machine: Workshop **changelog** page + all snapshots 2015–2018 (patch notes name items/archers/maps).
2. Workshop **discussions** (3 threads existed) via Wayback.
3. YouTube gameplay videos ("Archer Wars dota 2") — HUD, shop layout, item names, archer kits.
4. WC3 `Archer Wars: Legacy` `.w3x` (epicwar.com map 132484) — extract triggers/object data (w3x2lni or MPQ tools) as design reference for classes/items.
5. Output: `docs/research/original-dossier.md` — everything recoverable, organized by system.

**Gap rule:** anything still unknown after the sweep is designed fresh, keeping the original's counts and roles (5 archers, 19 items, 2 maps). This is a clean-room reimplementation of mechanics, not a copy of code/assets.

## 3. Repository and code architecture

Scaffold from ModDota `dota-ts-addon-template`:

```
archer-wars/
├── src/vscripts/           # TypeScript → Lua (game logic)
│   ├── gamemode.ts         # GameRules state machine: setup → hero pick → live → win at 20
│   ├── systems/            # killTracker, respawn, radarPulse, comebackXp, shopZone
│   ├── abilities/          # arrow projectiles, scout bird, flaming boulder (logic side)
│   └── lib/                # timers, projectile helpers, netTable helpers
├── src/panorama/           # TSX Panorama UI: kill counter/leaderboard, HUD, end screen
├── game/dota_addons/archer_wars/scripts/npc/
│   ├── npc_abilities_custom.txt   # KV ability definitions
│   ├── npc_items_custom.txt       # 19 items
│   └── npc_heroes_custom.txt      # 5 archers (reskinned Dota hero bases)
├── content/dota_addons/archer_wars/maps/   # Hammer map sources (VM-side)
├── scripts/                # sync-to-vm.ps1, smoke-test, vm-start/stop
└── docs/                   # research dossier, specs, plans
```

Principles:

- **Typecheck + tstl build is the primary local verification gate.** The agent iterates on Mac/CI without a VM round-trip; runtime testing is the second gate.
- Pure-logic modules (score math, comeback XP curve, radar timing) are engine-independent and unit-tested with vitest on Mac.
- Abilities/items defined declaratively in KV where possible; TS logic only where KV can't express behavior.
- Archers are built on existing Dota hero bases (e.g., Drow Ranger, Windrunner models) with custom kits — no custom model work in v1.

## 4. Windows VM pipeline

- GCP Windows Server 2022 + NVIDIA L4 GPU (~$1/hr while running), region us-central1. Steam + Dota 2 + Dota 2 Workshop Tools installed once (Steam Guard needs Carlos once).
- `scripts/sync-vm.ps1`: push addon files → `dota_addons/archer_wars`, run resourcecompiler, launch `dota2.exe -tools -addon archer_wars`.
- **Smoke test loop:** autoexec cfg launches the map with bot players, executes scripted console commands, dumps the console log; log syncs back and the agent parses it for script errors. This is the closest available approximation to autonomous playtesting.
- Interactive playtests: Carlos joins a hosted lobby from his Mac Dota client, or Parsec/RDP into the VM.
- Cost guard: auto-stop the VM on idle.

## 5. Build phases (end-to-end)

| # | Phase | Verification |
|---|-------|--------------|
| 0 | Deep-scrape → `original-dossier.md` | dossier committed |
| 1 | Scaffold TSTL repo, CI (typecheck + build) | green build |
| 2 | VM provision + tools + sync/smoke pipeline | smoke log round-trip works |
| 3 | Core loop: spawn, arrow skillshot, kill→score, respawn, win at 20 (blockout map) | smoke + manual |
| 4 | 5 archers + ability progression (arrow 2, bird, boulder, radar) | per-archer smoke |
| 5 | 19 items + center shop zone | buy/effect smoke |
| 6 | Comeback XP + polish (Dota VFX/sounds) | manual |
| 7 | Maps: 10-player arena + 5-player small map (Hammer blockout → art pass) | compile + perf check |
| 8 | Panorama UI full pass (killboard, HUD, end screen) | manual |
| 9 | Balance pass: bot lobbies + Carlos playtests | playtest sign-off |
| 10 | Workshop publish (Carlos's Steam auth required) | live Workshop page |

## 6. Error handling

- All event handlers pcall-wrapped with safe defaults; a script error must never hard-crash the lobby.
- Console logs are the debugging surface; the sync pipeline always retrieves them.
- Projectile/kill edge cases: simultaneous kills resolve by event order; kill 20 triggers immediate game-end state, further kills ignored.

## 7. Risks

| Risk | Mitigation |
|---|---|
| VM + Steam + GPU driver setup friction | One-time interactive setup session with Carlos; document as runbook |
| TSTL transpile quirks | Mature ModDota tooling; known workarounds; typecheck gate catches most |
| Original balance values unrecoverable | Own balance via Phase 9 playtests |
| Workshop name collision / takedown concern | New title allowed ("Archer Wars Remake" or fresh name decided at publish); mechanics are not copyrightable; no original code/assets used |

## 8. Legal posture

Clean-room reimplementation of game mechanics — mechanics/ideas are not copyright-protected. No code, scripts, or custom assets from the removed original are copied. Valve Dota 2 assets are used only inside Dota 2, per Workshop Tools terms. Optional courtesy email to the original authors (d2archerwars@gmail.com).
