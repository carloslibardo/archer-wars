# CLAUDE.md — Archer Wars

Dota 2 custom game remake of "Archer Wars" (original Workshop item `358561265`,
removed by moderation — this is a fresh rebuild). Skillshot-only 10-player FFA,
4 archer classes, 20 kills to win. TypeScript → Lua via TypeScriptToLua.

## Commands

```bash
bun install        # deps + postinstall symlinks game/ + content/ into dota_addons/
bun run build      # TS→Lua (tstl) + panorama (tsc). run-p build:*
bun run dev        # both compilers in --watch
bun run test       # vitest, pure-logic unit tests (run on Mac, no Dota needed)
bun run launch     # start Dota 2 with -tools -addon archer_wars (needs Dota installed)
```

CI (`.github/workflows/ci.yml`) runs typecheck + build + vitest on every push/PR.

## Where code lives

| Path | What |
|------|------|
| `src/vscripts/` | Game logic TS → compiles to `game/scripts/vscripts/*.lua` |
| `src/vscripts/bots/` | Bot engine: perception → agent FSM → kit advisors → executor |
| `src/vscripts/systems/` | Match systems (class select, shop zone, e2e/fill bots, difficulty chat, progression) |
| `src/vscripts/lib/` | Pure helpers (unit-testable; tests in `lib/__tests__/`) |
| `src/panorama/` | UI TS → compiles to `content/panorama/scripts/custom_game/` |
| `game/`, `content/` | Dota addon dirs (KV files, maps). Compiled Lua/JS here is **gitignored** |
| `mapgen/` | Python vmap transformer (radial FFA spawn ring + arena terrain/water painting) |
| `scripts/` | install/launch/publish + GCP VM control (`vm.sh`, `vm-smoke.ps1`) |
| `infra/` | Windows VM startup provisioning |
| `docs/superpowers/` | SDD ledger: design specs + implementation plans per feature |
| `docs/research/` | Recovered dossier of the original 2015 game (design source of truth) |
| `docs/PUBLISHING.md` | Steam Workshop publish runbook + automation ceiling |

## Architecture invariants (violating these caused real crashes)

- **Archers ARE base heroes overridden in place** (OAA pattern): Windrunner=Assault,
  Mirana=Sniper, Drow=Shadow, Clinkz=Demolitionist; tier-locked Hoodwink/Medusa/Sniper.
  `GetUnitName()` returns the BASE name — old `npc_dota_hero_*_custom` names never
  spawn. Any hero-keyed dispatch (e.g. `bots/kits/kitAdvisor.ts`) must key base names.
- **Seat bots with `dota_create_fake_clients`, never `dota_bot_populate`** — populate
  hard-crashes the tools client in this laneless FFA map (no traceback, process dies).
- **Resolve bot heroes via `lib/heroResolve.ts` `heroForPlayer()`**, not
  `PlayerResource.GetSelectedHeroEntity` — fake clients get heroes ASSIGNED
  (`CreateHeroForPlayer`), not selected, so SelectedHeroEntity is nil for them.
- Skillshot-only: heroes have ~0 right-click damage; all damage flows through
  abilities → `lib/arrowHitPipeline.ts` (ults deliberately bypass it).
- Bots are convar-driven: `archer_wars_fill_bots` (auto-fill, default 1),
  `archer_wars_bot_difficulty` (0–3), `archer_wars_e2e` (headless smoke mode).
  Host can type `-difficulty easy|medium|hard|unfair` in all-chat pre-horn.

## Testing strategy

1. **Unit (Mac, fast)**: vitest over pure logic — `bun run test`. Keep game-API-free
   logic in `lib/` / pure kit advisors so it stays testable here.
2. **Headless e2e smoke (Windows GPU VM)**: `scripts/vm-smoke.ps1` — compiles
   resources, launches Dota in tools mode with `archer_wars_e2e 1`, bots play FFA,
   scans console.log for script errors + `[E2E]` win marker. Must run in the VM's
   interactive session (scheduled task), not over SSH. VM control: `scripts/vm.sh
   {start|stop|tunnel|ssh}` (GCP `archer-wars-dev`, project `<gcp-project-id>`).
3. **Manual playtest**: `bun run launch` on any machine with Dota 2 installed.

The VM is only needed for step 2 (and for Workshop publish tooling). Local build
and local play need only Dota 2 + Workshop Tools on the machine you play on.

## Conventions

- Bun is the package manager/runner. Strict TypeScript. English everywhere.
- Compiled artifacts (`game/scripts/vscripts/**/*.lua`, panorama JS) are build
  outputs — never commit them; never edit Lua directly.
- Features follow SDD: design spec in `docs/superpowers/specs/`, plan in
  `docs/superpowers/plans/`, then implementation. Balance numbers trace to the
  research dossier (`docs/research/original-dossier.md`) or are tagged DESIGN-FRESH.
- TSTL truthiness warnings ("Only false and nil evaluate to 'false'") in
  scout_bird/archer_ward/burning_arrow are known and benign.
